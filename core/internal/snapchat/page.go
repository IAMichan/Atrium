package snapchat

import (
	"context"
	"strconv"
	"strings"
	"time"

	"maunium.net/go/mautrix/bridgev2/networkid"
)

// What the page script (app/src/main/snapchat/inject.js) sends.

type pageUser struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Username string `json:"username"`
	Avatar   string `json:"avatar"`
}

type pageChat struct {
	ID      string   `json:"id"`
	Group   bool     `json:"group"`
	Title   string   `json:"title"`
	Members []string `json:"members"`
	// Updated is when something last happened in the chat, in milliseconds.
	Updated int64 `json:"updated"`
	// Retention is how many seconds a message stays after it was read; below zero is for ever.
	Retention *int64 `json:"retention"`
}

type pageMessage struct {
	// ID counts up within a chat. It is a string because JavaScript numbers cannot hold it.
	ID      string   `json:"id"`
	Sender  string   `json:"sender"`
	Kind    int      `json:"kind"`
	Content []byte   `json:"content"`
	Created int64    `json:"created"`
	State   int      `json:"state"`
	SeenBy  []string `json:"seenBy"`
	Saved   bool     `json:"saved"`
	ReplyTo string   `json:"replyTo"`
	// Files are the photos, videos and voice messages that stay in the chat, never those of a Snap.
	Files     []pageFile     `json:"files"`
	Reactions []pageReaction `json:"reactions"`
}

type pageFile struct {
	// Type is image, gif, video, audio or unknown.
	Type   string `json:"type"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
}

type pageReaction struct {
	User string `json:"user"`
	// Type is a number in reactionEmojis.
	Type  int    `json:"type"`
	Emoji string `json:"emoji"`
}

const (
	stateCommitted         = 2
	statePendingDecryption = 5
)

func (m *pageMessage) number() int64 {
	return parseNumber(m.ID)
}

func (m *pageMessage) time() time.Time { return time.UnixMilli(m.Created) }

type pageState struct {
	Status string    `json:"status"`
	User   *pageUser `json:"user"`
	Error  string    `json:"error"`
}

const (
	statusConnecting = "connecting"
	statusReady      = "ready"
	statusSignedOut  = "signed_out"
	statusError      = "error"
	statusClosed     = "closed"
)

type pageChats struct {
	Chats []pageChat `json:"chats"`
	Users []pageUser `json:"users"`
}

type pageHistory struct {
	Chat     *pageChat     `json:"chat"`
	Messages []pageMessage `json:"messages"`
	More     bool          `json:"more"`
	Users    []pageUser    `json:"users"`
}

// A message number is only unique within its chat.
func messageID(chat, id string) networkid.MessageID { return networkid.MessageID(chat + ":" + id) }

func messageNumber(id networkid.MessageID) (string, bool) {
	_, n, ok := strings.Cut(string(id), ":")
	if _, err := strconv.ParseInt(n, 10, 64); !ok || err != nil {
		return "", false
	}
	return n, true
}

const (
	callTimeout = 45 * time.Second
	fileTimeout = 3 * time.Minute
)

type args map[string]any

func (s *Connector) call(ctx context.Context, session, op string, in, out any) error {
	limit := callTimeout
	if op == "file" {
		limit = fileTimeout
	}
	ctx, cancel := context.WithTimeout(ctx, limit)
	defer cancel()
	return s.Host.Call(ctx, NetworkID, session, op, in, out)
}

func parseNumber(s string) int64 {
	n, _ := strconv.ParseInt(s, 10, 64)
	return n
}

func formatNumber(n int64) string { return strconv.FormatInt(n, 10) }
