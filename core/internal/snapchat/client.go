package snapchat

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"go.mau.fi/util/ptr"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/bridgev2/status"
	"maunium.net/go/mautrix/event"

	"github.com/IAMichan/atrium/core/internal/webhost"
)

const (
	// checkEvery is how often the page is asked for, so it comes back after the app restarted.
	checkEvery = time.Minute
	// retryAfter is the wait after a failed try.
	retryAfter = 15 * time.Second
	// maxText is the longest message Snapchat takes.
	maxText   = 31000
	maxAvatar = 5 << 20
	// afterViewing keeps a message for a moment in chats where it goes away once it was read.
	afterViewing = 5 * time.Minute
)

// client implements bridgev2.NetworkAPI for one account.
type client struct {
	conn  *Connector
	login *bridgev2.UserLogin

	mu    sync.Mutex
	stop  context.CancelFunc
	ready bool
	users map[string]pageUser
	chats map[string]*chatState
}

// chatState is what the client remembers of a chat while Atrium runs.
type chatState struct {
	// seen has the messages that were passed on, with a print of their content.
	seen map[int64]seenMessage
	// readBy has the last message each member has seen.
	readBy map[string]int64
	// sending counts messages on their way out. Changes wait until those are done, because
	// Atrium would otherwise take its own message for a new one.
	sending int
	waiting *pageHistory
	// unmatched are sent texts whose message was not found yet.
	unmatched []string
	retries   int
}

type seenMessage struct {
	kind      int
	print     string
	reactions string
}

var (
	_ bridgev2.NetworkAPI                    = (*client)(nil)
	_ bridgev2.BackfillingNetworkAPI         = (*client)(nil)
	_ bridgev2.RedactionHandlingNetworkAPI   = (*client)(nil)
	_ bridgev2.ReactionHandlingNetworkAPI    = (*client)(nil)
	_ bridgev2.ReadReceiptHandlingNetworkAPI = (*client)(nil)
	_ bridgev2.TypingHandlingNetworkAPI      = (*client)(nil)
	_ bridgev2.ContactListingNetworkAPI      = (*client)(nil)
	_ bridgev2.UserSearchingNetworkAPI       = (*client)(nil)
)

func newClient(s *Connector, login *bridgev2.UserLogin) *client {
	return &client{conn: s, login: login, users: map[string]pageUser{}, chats: map[string]*chatState{}}
}

func (c *client) session() string { return c.login.Metadata.(*loginMetadata).Session }

func (c *client) call(ctx context.Context, op string, in, out any) error {
	if !c.IsLoggedIn() {
		return bridgev2.ErrNotLoggedIn
	}
	return c.conn.call(ctx, c.session(), op, in, out)
}

// --- connection -----------------------------------------------------------------

func (c *client) Connect(ctx context.Context) {
	c.Disconnect()
	ctx, cancel := context.WithCancel(ctx)
	unsubscribe := c.conn.Host.Subscribe(c.session(), func(e webhost.Event) { c.handle(ctx, e) })
	c.mu.Lock()
	c.stop = func() {
		cancel()
		unsubscribe()
	}
	c.mu.Unlock()
	c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateConnecting})
	go c.keepOpen(ctx)
}

// keepOpen asks for the page and keeps asking: the app may start later than the core, or restart.
func (c *client) keepOpen(ctx context.Context) {
	fresh := true
	for {
		wait := checkEvery
		err := c.conn.call(ctx, c.session(), "open", args{"fresh": fresh}, nil)
		switch {
		case ctx.Err() != nil:
			return
		case err != nil:
			wait, fresh = retryAfter, true
			c.setReady(false)
			c.login.Log.Warn().Err(err).Msg("Could not open Snapchat")
			c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateTransientDisconnect, Error: "snapchat-page", Message: reason(err)})
		default:
			fresh = false
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
	}
}

func reason(err error) string {
	if errors.Is(err, webhost.ErrNoHost) {
		return "Snapchat needs the Atrium desktop app to be open."
	}
	return ""
}

// Disconnect stops listening. The page stays, so that connecting again is quick.
func (c *client) Disconnect() {
	c.mu.Lock()
	stop := c.stop
	c.stop, c.ready = nil, false
	c.mu.Unlock()
	if stop != nil {
		stop()
	}
}

func (c *client) IsLoggedIn() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.ready
}

func (c *client) setReady(v bool) {
	c.mu.Lock()
	c.ready = v
	c.mu.Unlock()
}

func (c *client) LogoutRemote(ctx context.Context) {
	c.Disconnect()
	if err := c.conn.call(ctx, c.session(), "close", args{"wipe": true}, nil); err != nil {
		c.login.Log.Warn().Err(err).Msg("Could not remove the Snapchat session")
	}
}

func (c *client) handle(ctx context.Context, e webhost.Event) {
	if ctx.Err() != nil {
		return
	}
	var err error
	switch e.Type {
	case "state":
		var st pageState
		if err = json.Unmarshal(e.Data, &st); err == nil {
			c.handleState(&st)
		}
	case "chats":
		var list pageChats
		if err = json.Unmarshal(e.Data, &list); err == nil {
			c.learn(list.Users)
			for i := range list.Chats {
				c.syncChat(&list.Chats[i])
			}
		}
	case "chat":
		var h pageHistory
		if err = json.Unmarshal(e.Data, &h); err == nil && h.Chat != nil {
			c.learn(h.Users)
			c.handleChat(ctx, &h)
		}
	}
	if err != nil {
		c.login.Log.Err(err).Str("type", e.Type).Msg("Could not read an event of Snapchat")
	}
}

func (c *client) handleState(st *pageState) {
	switch st.Status {
	case statusReady:
		if st.User != nil && st.User.ID != string(c.login.ID) {
			c.setReady(false)
			c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateBadCredentials, Error: "snapchat-other-account"})
			return
		}
		c.setReady(true)
		if st.User != nil {
			c.learn([]pageUser{*st.User})
		}
		c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateConnected})
	case statusConnecting:
		c.setReady(false)
		c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateConnecting})
	case statusSignedOut:
		// Opening the page again would only show the sign-in page, so stop asking for it.
		c.Disconnect()
		c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateBadCredentials, Error: "snapchat-signed-out"})
	case statusError:
		c.setReady(false)
		c.login.BridgeState.Send(status.BridgeState{StateEvent: status.StateTransientDisconnect, Error: "snapchat-page", Message: st.Error})
	}
}

// --- people and chats -------------------------------------------------------------

func (c *client) me() string { return string(c.login.ID) }

func (c *client) IsThisUser(_ context.Context, id networkid.UserID) bool { return string(id) == c.me() }

func (c *client) learn(users []pageUser) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, u := range users {
		if u.ID != "" {
			c.users[u.ID] = u
		}
	}
}

func (c *client) user(id string) (pageUser, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	u, ok := c.users[id]
	return u, ok
}

func (c *client) sender(id string) bridgev2.EventSender {
	s := bridgev2.EventSender{Sender: networkid.UserID(id), IsFromMe: id == c.me()}
	if s.IsFromMe {
		s.SenderLogin = c.login.ID
	}
	return s
}

func (c *client) portalKey(chat string) networkid.PortalKey {
	return networkid.PortalKey{ID: networkid.PortalID(chat), Receiver: c.login.ID}
}

func (c *client) userInfo(u *pageUser) *bridgev2.UserInfo {
	name := u.Name
	if name == "" {
		name = u.Username
	}
	if name == "" {
		name = "Snapchat user"
	}
	info := &bridgev2.UserInfo{Name: &name, Avatar: &bridgev2.Avatar{Remove: true}}
	if u.Username != "" {
		info.Identifiers = []string{"snapchat:" + u.Username}
	}
	if link := u.Avatar; link != "" {
		info.Avatar = &bridgev2.Avatar{ID: networkid.AvatarID(link), Get: func(ctx context.Context) ([]byte, error) { return download(ctx, link) }}
	}
	return info
}

const bitmoji = "https://sdk.bitmoji.com/"

func download(ctx context.Context, link string) ([]byte, error) {
	path, ok := strings.CutPrefix(link, bitmoji)
	if !ok {
		return nil, errors.New("not an address of a Bitmoji")
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, bitmoji+path, http.NoBody)
	if err != nil {
		return nil, err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("the picture could not be loaded: %s", res.Status)
	}
	return io.ReadAll(io.LimitReader(res.Body, maxAvatar))
}

func (c *client) GetUserInfo(ctx context.Context, ghost *bridgev2.Ghost) (*bridgev2.UserInfo, error) {
	u, ok := c.user(string(ghost.ID))
	if !ok {
		var out struct {
			Users []pageUser `json:"users"`
		}
		if err := c.call(ctx, "users", args{"ids": []string{string(ghost.ID)}}, &out); err != nil {
			return nil, err
		}
		c.learn(out.Users)
		if u, ok = c.user(string(ghost.ID)); !ok {
			return nil, nil
		}
	}
	return c.userInfo(&u), nil
}

func (c *client) GetChatInfo(ctx context.Context, portal *bridgev2.Portal) (*bridgev2.ChatInfo, error) {
	h, err := c.fetch(ctx, string(portal.ID), "")
	if err != nil {
		return nil, err
	}
	if h.Chat == nil {
		return nil, errors.New("snapchat does not know this chat")
	}
	return c.chatInfo(h.Chat), nil
}

func (c *client) chatInfo(chat *pageChat) *bridgev2.ChatInfo {
	members := &bridgev2.ChatMemberList{IsFull: true, TotalMemberCount: len(chat.Members)}
	var names []string
	hasMe := false
	for _, id := range chat.Members {
		m := bridgev2.ChatMember{EventSender: c.sender(id), Membership: event.MembershipJoin}
		if u, ok := c.user(id); ok {
			m.UserInfo = c.userInfo(&u)
			if id != c.me() {
				names = append(names, *m.UserInfo.Name)
			}
		}
		hasMe = hasMe || id == c.me()
		if !chat.Group && id != c.me() {
			members.OtherUserID = networkid.UserID(id)
		}
		members.Members = append(members.Members, m)
	}
	if !hasMe {
		members.Members = append(members.Members, bridgev2.ChatMember{EventSender: c.sender(c.me()), Membership: event.MembershipJoin})
		members.TotalMemberCount++
	}
	info := &bridgev2.ChatInfo{Members: members, CanBackfill: true, Type: ptr.Ptr(database.RoomTypeDM)}
	if chat.Group {
		name := chat.Title
		if name == "" {
			name = strings.Join(names, ", ")
		}
		info.Type, info.Name = ptr.Ptr(database.RoomTypeDefault), &name
	}
	retention := chat.Retention
	info.ExtraUpdates = func(_ context.Context, portal *bridgev2.Portal) bool {
		meta := portal.Metadata.(*portalMetadata)
		if retention == nil || (meta.Retention != nil && *meta.Retention == *retention) {
			return false
		}
		meta.Retention = retention
		return true
	}
	return info
}

func (c *client) GetCapabilities(context.Context, *bridgev2.Portal) *event.RoomFeatures {
	return &event.RoomFeatures{
		ID:                  "app.atrium.snapchat.1",
		MaxTextLength:       maxText,
		Reply:               event.CapLevelFullySupported,
		Delete:              event.CapLevelFullySupported,
		Reaction:            event.CapLevelFullySupported,
		AllowedReactions:    allowedReactions,
		ReadReceipts:        true,
		TypingNotifications: true,
	}
}

func (c *client) loadFriends(ctx context.Context) ([]pageUser, error) {
	var out struct {
		Users []pageUser `json:"users"`
	}
	if err := c.call(ctx, "friends", nil, &out); err != nil {
		return nil, err
	}
	c.learn(out.Users)
	return out.Users, nil
}

func (c *client) contact(u *pageUser) *bridgev2.ResolveIdentifierResponse {
	return &bridgev2.ResolveIdentifierResponse{UserID: networkid.UserID(u.ID), UserInfo: c.userInfo(u)}
}

func (c *client) GetContactList(ctx context.Context) ([]*bridgev2.ResolveIdentifierResponse, error) {
	return c.SearchUsers(ctx, "")
}

// SearchUsers looks through the friends of the account: Snapchat only lets friends chat.
func (c *client) SearchUsers(ctx context.Context, query string) ([]*bridgev2.ResolveIdentifierResponse, error) {
	friends, err := c.loadFriends(ctx)
	if err != nil {
		return nil, err
	}
	query = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(query), "@"))
	out := []*bridgev2.ResolveIdentifierResponse{}
	for i := range friends {
		u := &friends[i]
		if strings.Contains(strings.ToLower(u.Name), query) || strings.Contains(strings.ToLower(u.Username), query) {
			out = append(out, c.contact(u))
		}
	}
	return out, nil
}

func (c *client) ResolveIdentifier(ctx context.Context, identifier string, createChat bool) (*bridgev2.ResolveIdentifierResponse, error) {
	friends, err := c.loadFriends(ctx)
	if err != nil {
		return nil, err
	}
	name := strings.TrimPrefix(strings.TrimSpace(identifier), "@")
	i := slices.IndexFunc(friends, func(u pageUser) bool { return u.ID == name || strings.EqualFold(u.Username, name) })
	if i < 0 {
		return nil, fmt.Errorf("%w: add this person as a friend in Snapchat first", bridgev2.ErrResolveIdentifierTryNext)
	}
	out := c.contact(&friends[i])
	if createChat {
		var h pageHistory
		if err = c.call(ctx, "dm", args{"user": friends[i].ID}, &h); err != nil {
			return nil, err
		}
		if h.Chat == nil {
			return nil, errors.New("snapchat did not open a chat with this person")
		}
		c.learn(h.Users)
		out.Chat = &bridgev2.CreateChatResponse{PortalKey: c.portalKey(h.Chat.ID), PortalInfo: c.chatInfo(h.Chat)}
	}
	return out, nil
}
