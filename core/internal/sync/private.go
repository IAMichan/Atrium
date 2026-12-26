package sync

import (
	"context"
	"encoding/json"

	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
)

// ReadsPrivately says whether the user reads a chat without telling the other side, by the same rules
// as the app (privacyOf in lib/prefs.ts): the choice for the conversation, or else the general one.
// When that cannot be read it says yes, because a receipt cannot be taken back.
func (e *Engine) ReadsPrivately(ctx context.Context, chat *model.Chat) bool {
	doc, err := e.st.settings()
	if err != nil {
		return true
	}
	// The app keeps a choice under the name of one of the chats with that person.
	chats := []*model.Chat{chat}
	if chat.Kind == "dm" && chat.ContactID != "" {
		all, err := e.Store.ContactChats(ctx, chat.ContactID)
		if err != nil {
			return true
		}
		chats = append(chats, all...)
	}
	shown := false
	for _, c := range chats {
		var own struct {
			Incognito *bool `json:"incognito"`
		}
		key := chatKey(store.SyncChat{Network: c.Network, AccountID: c.AccountID, Kind: c.Kind, OtherRemoteID: c.OtherRemoteID, RoomID: c.RoomID})
		if json.Unmarshal(doc["chatpref:"+key], &own) != nil || own.Incognito == nil {
			continue
		}
		if *own.Incognito {
			return true
		}
		shown = true
	}
	return !shown && flag(doc["pref:hideReceipts"])
}
