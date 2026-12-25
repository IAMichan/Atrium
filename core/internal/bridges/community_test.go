package bridges

import (
	"context"
	"testing"
	"time"

	"go.mau.fi/util/ptr"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/id"

	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
)

// A group tells which community it is in. Without a photo it shows the one of its community, and photos that a connector hands out
// for later end up as files that exist.
func TestCommunity(t *testing.T) {
	hasCommunities["signal"] = true
	t.Cleanup(func() { delete(hasCommunities, "signal") })
	m, _, client, _ := startLater(t)
	ctx := context.Background()
	br := client.login.Bridge

	portal := func(name string) *bridgev2.Portal {
		t.Helper()
		p, err := br.GetPortalByKey(ctx, networkid.PortalKey{ID: networkid.PortalID(name), Receiver: client.login.ID})
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	// As the WhatsApp connector does it: the photo is set apart from the other details.
	setPhoto := func(p *bridgev2.Portal, photo string) {
		t.Helper()
		avatar := &bridgev2.Avatar{ID: "remove", Remove: true}
		if photo != "" {
			uri, _, err := br.GenerateContentURI(ctx, p.MXID, networkid.MediaID(photo))
			if err != nil {
				t.Fatal(err)
			}
			avatar = &bridgev2.Avatar{ID: networkid.AvatarID(photo), MXC: uri, Hash: [32]byte{photo[0]}}
		}
		p.UpdateInfo(ctx, &bridgev2.ChatInfo{ExtraUpdates: func(ctx context.Context, p *bridgev2.Portal) bool {
			//lint:ignore SA1019 the WhatsApp connector does the same
			return p.Internal().UpdateAvatar(ctx, avatar, nil, time.Time{}, false)
		}}, client.login, nil, time.Time{})
	}
	shows := func(room id.RoomID, want string) {
		t.Helper()
		eventually(t, "photo "+want, func() (bool, bool) {
			chat, err := m.store.GetChat(ctx, store.ChatIDFromRoom(string(room)))
			if err != nil {
				return false, false
			}
			if want == "" {
				return true, chat.AvatarURL == ""
			}
			mid, ok := mediaOf(chat)
			if !ok {
				return false, false
			}
			data, err := m.media.Read(mid)
			return true, err == nil && string(data) == "file "+want
		})
	}

	community, group := portal("community"), portal("team")
	// Without members the bridge would ask the network for the details again.
	about := &bridgev2.ChatInfo{Name: ptr.Ptr("Community"), Type: ptr.Ptr(database.RoomTypeSpace), Members: client.chatInfo("team").Members}
	if err := community.CreateMatrixRoom(ctx, client.login, about); err != nil {
		t.Fatal(err)
	}
	info := client.chatInfo("team")
	info.ParentID = ptr.Ptr(community.ID)
	if err := group.CreateMatrixRoom(ctx, client.login, info); err != nil {
		t.Fatal(err)
	}

	setPhoto(community, "first")
	shows(group.MXID, "first")
	setPhoto(community, "second")
	shows(group.MXID, "second")
	setPhoto(group, "own")
	shows(group.MXID, "own")
	setPhoto(community, "third")
	shows(community.MXID, "third")
	shows(group.MXID, "own")
	setPhoto(group, "")
	shows(group.MXID, "third")
	setPhoto(community, "")
	shows(group.MXID, "")

	in := func(room id.RoomID, want string) {
		t.Helper()
		eventually(t, "community "+want, func() (bool, bool) {
			chat, err := m.store.GetChat(ctx, store.ChatIDFromRoom(string(room)))
			return err == nil, err == nil && chat.Community == want
		})
	}
	change := func(p *bridgev2.Portal, info *bridgev2.ChatInfo) {
		t.Helper()
		p.UpdateInfo(ctx, info, client.login, nil, time.Time{})
	}
	in(group.MXID, "Community")
	leads := func(name, photo string) {
		t.Helper()
		eventually(t, "leads to "+name, func() (bool, bool) {
			chat, err := m.store.GetChat(ctx, store.ChatIDFromRoom(string(group.MXID)))
			if err != nil {
				return false, false
			}
			c := chat.InCommunity
			return true, c != nil && c.ID == store.ChatIDFromRoom(string(community.MXID)) && c.Name == name && (c.AvatarURL != "") == (photo != "")
		})
	}
	leads("Community", "")
	setPhoto(community, "fourth")
	leads("Community", "fourth")
	setPhoto(community, "")
	leads("Community", "")
	change(community, &bridgev2.ChatInfo{Name: ptr.Ptr("Neighbours")})
	in(group.MXID, "Neighbours")
	// The announcements have the name of the community: once is enough.
	change(group, &bridgev2.ChatInfo{Name: ptr.Ptr("Neighbours")})
	in(group.MXID, "")
	leads("Neighbours", "")
	change(group, &bridgev2.ChatInfo{Name: ptr.Ptr("Garden")})
	in(group.MXID, "Neighbours")
	change(group, &bridgev2.ChatInfo{ParentID: ptr.Ptr(networkid.PortalID(""))})
	in(group.MXID, "")
	if chat, err := m.store.GetChat(ctx, store.ChatIDFromRoom(string(group.MXID))); err != nil || chat.InCommunity != nil {
		t.Fatalf("still in %v, %v", chat, err)
	}
}

func mediaOf(chat *model.Chat) (string, bool) {
	const prefix = "/v1/media/"
	if len(chat.AvatarURL) <= len(prefix) {
		return "", false
	}
	return chat.AvatarURL[len(prefix):], true
}
