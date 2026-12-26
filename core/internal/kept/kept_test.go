package kept

import (
	"bytes"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/rs/zerolog"

	"github.com/IAMichan/atrium/core/internal/events"
	"github.com/IAMichan/atrium/core/internal/media"
	"github.com/IAMichan/atrium/core/internal/model"
	"github.com/IAMichan/atrium/core/internal/store"
	"github.com/IAMichan/atrium/core/internal/vault"
)

func TestFilesOfDeletedMessages(t *testing.T) {
	ctx, dir := t.Context(), t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "atrium.db"), events.NewHub())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	md, err := media.New(filepath.Join(dir, "media"))
	if err != nil {
		t.Fatal(err)
	}
	Start(ctx, zerolog.Nop(), st, md, vault.InMemory())
	eventually := func(what string, ok func() bool) {
		t.Helper()
		for range 400 {
			if ok() {
				return
			}
			time.Sleep(25 * time.Millisecond)
		}
		t.Fatal("timed out: " + what)
	}

	if _, err = st.UpsertAccount(ctx, "a", store.AccountPatch{Network: "signal", State: model.StateConnected}); err != nil {
		t.Fatal(err)
	}
	chat, err := st.ResolveChat(ctx, "!signal.1:x", store.ChatMeta{AccountID: "a", Network: "signal", Kind: "group"})
	if err != nil {
		t.Fatal(err)
	}
	put := func(text string, messages ...string) string {
		t.Helper()
		id, size, err := md.Put(strings.NewReader(text))
		if err == nil {
			err = st.PutMediaMeta(ctx, store.MediaMeta{ID: id, Mime: "image/png", Size: size})
		}
		for _, m := range messages {
			if err == nil {
				_, err = st.InsertMessage(ctx, store.NewMessage{ID: m, ChatID: chat.ID, Kind: "media", Attachments: []model.Attachment{{ID: id, Kind: "image"}}})
			}
		}
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	alone, shared := put("only here", "1"), put("in two messages", "2", "3")
	for _, id := range []string{"1", "2"} {
		if _, err = st.MarkMessageDeleted(ctx, id); err != nil {
			t.Fatal(err)
		}
	}
	eventually("the file is encrypted", func() bool { return md.Sealed(alone) && !md.Plain(alone) })
	path, _ := md.Path(alone)
	if raw, _ := os.ReadFile(path + ".sealed"); len(raw) == 0 || bytes.Contains(raw, []byte("only here")) {
		t.Error("the file is not encrypted")
	}
	f, size, sealed, err := md.Reader(alone)
	if err != nil || !sealed || size != 9 {
		t.Fatal(size, sealed, err)
	}
	if raw, _ := io.ReadAll(f); string(raw) != "only here" {
		t.Errorf("read %q", raw)
	}
	_ = f.Close()
	if !md.Plain(shared) || md.Sealed(shared) {
		t.Error("a file that another message still shows was encrypted")
	}

	if err = st.ForgetDeleted(ctx, "1"); err != nil {
		t.Fatal(err)
	}
	eventually("the file is gone", func() bool { return !md.Has(alone) })

	// Of a message whose time is up and of a chat that is removed, no file stays, in clear or not.
	vanished, both := put("vanishes", "4"), put("in a message that stays", "5", "6")
	for _, id := range []string{"4", "5"} {
		if _, err = st.ExpireMessage(ctx, id); err != nil {
			t.Fatal(err)
		}
	}
	eventually("the file of the vanished message is gone", func() bool { return !md.Has(vanished) })
	if !md.Plain(both) || !md.Plain(shared) {
		t.Error("a file that another message still shows was removed")
	}
	sealed2 := put("deleted before the chat", "7")
	if _, err = st.MarkMessageDeleted(ctx, "7"); err != nil {
		t.Fatal(err)
	}
	eventually("the file is encrypted", func() bool { return !md.Plain(sealed2) })
	unrelated := put("being saved for a new message")
	if err = st.DeleteChatByRoom(ctx, "!signal.1:x"); err != nil {
		t.Fatal(err)
	}
	eventually("the files of the chat are gone", func() bool { return !md.Has(both) && !md.Has(shared) && !md.Has(sealed2) })
	if !md.Plain(unrelated) {
		t.Error("a file that no removed message had is gone")
	}

	if chat, err = st.ResolveChat(ctx, "!signal.2:x", store.ChatMeta{AccountID: "a", Network: "signal", Kind: "group"}); err != nil {
		t.Fatal(err)
	}
	last := put("of the account", "8")
	if err = st.DeleteAccount(ctx, "a"); err != nil {
		t.Fatal(err)
	}
	eventually("the files of the account are gone", func() bool { return !md.Has(last) })
}

// The same photo comes in again just after it was dropped. Its new message is not there yet.
func TestAFileThatComesInAgainStays(t *testing.T) {
	ctx, dir := t.Context(), t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "atrium.db"), events.NewHub())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	md, err := media.New(filepath.Join(dir, "media"))
	if err != nil {
		t.Fatal(err)
	}
	put := func(text string) string {
		t.Helper()
		id, size, err := md.Put(strings.NewReader(text))
		if err == nil {
			err = st.PutMediaMeta(ctx, store.MediaMeta{ID: id, Mime: "image/png", Size: size})
		}
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	gone, again := put("gone"), put("again")
	k := &Keeper{Store: st, Media: md, wake: make(chan struct{}, 1), dropped: map[string]time.Time{}}
	time.Sleep(50 * time.Millisecond)
	k.drop([]string{gone, again})
	time.Sleep(50 * time.Millisecond)
	put("again")
	if err = k.Sweep(ctx); err != nil {
		t.Fatal(err)
	}
	if md.Has(gone) || !md.Plain(again) {
		t.Errorf("the dropped file is there: %v, the one that came again: %v", md.Has(gone), md.Plain(again))
	}
}
