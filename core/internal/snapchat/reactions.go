package snapchat

import (
	"context"
	"errors"
	"strconv"
	"strings"

	"go.mau.fi/util/variationselector"
	"maunium.net/go/mautrix/bridgev2"
	"maunium.net/go/mautrix/bridgev2/database"
	"maunium.net/go/mautrix/bridgev2/networkid"
	"maunium.net/go/mautrix/bridgev2/simplevent"
)

// reactionEmojis are the reactions of Snapchat, which it numbers from 1.
var reactionEmojis = []string{1: "❤️", "😂", "🔥", "👍", "👎", "😢", "😮", "❓", "😘", "😭", "💀", "❗", "😡", "🫡"}

var allowedReactions = reactionEmojis[1:]

// skinTones are left out of a reaction: Snapchat has none.
var skinTones = strings.NewReplacer("🏻", "", "🏼", "", "🏽", "", "🏾", "", "🏿", "")

func reactionType(emoji string) (int, bool) {
	emoji = variationselector.Remove(skinTones.Replace(emoji))
	for i, e := range reactionEmojis {
		if i > 0 && variationselector.Remove(e) == emoji {
			return i, true
		}
	}
	return 0, false
}

func (c *client) reactions(m *pageMessage) []*bridgev2.BackfillReaction {
	var out []*bridgev2.BackfillReaction
	for _, r := range m.Reactions {
		reaction := &bridgev2.BackfillReaction{Sender: c.sender(r.User)}
		switch {
		case r.Emoji != "":
			reaction.Emoji, reaction.EmojiID = r.Emoji, networkid.EmojiID(r.Emoji)
		case r.Type > 0 && r.Type < len(reactionEmojis):
			reaction.Emoji, reaction.EmojiID = reactionEmojis[r.Type], networkid.EmojiID(strconv.Itoa(r.Type))
		default:
			continue
		}
		out = append(out, reaction)
	}
	return out
}

func (c *client) reactionSync(chat string, m *pageMessage) bridgev2.RemoteEvent {
	data := &bridgev2.ReactionSyncData{Users: map[networkid.UserID]*bridgev2.ReactionSyncUser{}, HasAllUsers: true}
	for _, r := range c.reactions(m) {
		user := data.Users[r.Sender.Sender]
		if user == nil {
			user = &bridgev2.ReactionSyncUser{HasAllReactions: true}
			data.Users[r.Sender.Sender] = user
		}
		user.Reactions = append(user.Reactions, r)
	}
	return &simplevent.ReactionSync{
		EventMeta:     simplevent.EventMeta{Type: bridgev2.RemoteEventReactionSync, PortalKey: c.portalKey(chat)},
		TargetMessage: messageID(chat, m.ID), Reactions: data,
	}
}

func (c *client) PreHandleMatrixReaction(_ context.Context, msg *bridgev2.MatrixReaction) (bridgev2.MatrixReactionPreResponse, error) {
	n, ok := reactionType(msg.Content.RelatesTo.Key)
	if !ok {
		return bridgev2.MatrixReactionPreResponse{}, errors.New("snapchat only has these reactions: " + strings.Join(allowedReactions, " "))
	}
	return bridgev2.MatrixReactionPreResponse{
		SenderID: networkid.UserID(c.me()), EmojiID: networkid.EmojiID(strconv.Itoa(n)), Emoji: reactionEmojis[n],
	}, nil
}

func (c *client) HandleMatrixReaction(ctx context.Context, msg *bridgev2.MatrixReaction) (*database.Reaction, error) {
	return &database.Reaction{}, c.react(ctx, msg.Portal, msg.TargetMessage.ID, msg.PreHandleResp.EmojiID, true)
}

func (c *client) HandleMatrixReactionRemove(ctx context.Context, msg *bridgev2.MatrixReactionRemove) error {
	return c.react(ctx, msg.Portal, msg.TargetReaction.MessageID, msg.TargetReaction.EmojiID, false)
}

func (c *client) react(ctx context.Context, portal *bridgev2.Portal, target networkid.MessageID, emoji networkid.EmojiID, on bool) error {
	n, ok := messageNumber(target)
	if !ok {
		return errors.New("snapchat has not confirmed this message yet")
	}
	typ, err := strconv.Atoi(string(emoji))
	if err != nil {
		return errors.New("this reaction can only be removed in Snapchat")
	}
	return c.call(ctx, "react", args{"chat": string(portal.ID), "id": n, "type": typ, "on": on}, nil)
}
