package bridges

import (
	"context"
	"errors"
	"testing"

	"maunium.net/go/mautrix/bridgev2"

	"github.com/IAMichan/atrium/core/internal/model"
)

// changingNet can edit and delete, or refuses to.
type changingNet struct {
	*lineNet
	refuse error
}

func (c *changingNet) HandleMatrixEdit(context.Context, *bridgev2.MatrixEdit) error { return c.refuse }
func (c *changingNet) HandleMatrixMessageRemove(context.Context, *bridgev2.MatrixMessageRemove) error {
	return c.refuse
}

func TestAChangeThatTheNetworkRefusesIsTold(t *testing.T) {
	m, st, line, chat := startLine(t)
	ctx := context.Background()
	c := &changingNet{lineNet: line, refuse: errors.New("too old")}
	line.login.Client = c
	msg := waitStatus(t, st, sendText(t, m, chat, "Hi *Bob*").ID, model.StatusSent)
	_, _, ch, cancel := testHub.Subscribe(testHub.Seq())
	defer cancel()
	told := func() model.ChangeRefused {
		t.Helper()
		return eventually(t, "the refusal", func() (model.ChangeRefused, bool) {
			for {
				select {
				case e := <-ch:
					if r, ok := e.Data.(model.ChangeRefused); ok && e.Type == "change.refused" {
						return r, true
					}
				default:
					return model.ChangeRefused{}, false
				}
			}
		})
	}

	// The others still see the old text, so it must not look changed here.
	if err := m.Edit(ctx, chat, msg, "Bye"); err != nil {
		t.Fatal(err)
	}
	if r := told(); r.Action != "edit" || r.MessageID != msg.ID || r.ChatID != chat.ID || r.Reason == "" {
		t.Errorf("told %+v", r)
	}
	got, err := st.GetMessage(ctx, msg.ID)
	if err != nil || got.Text != msg.Text || got.HTML != msg.HTML || got.EditedAt != 0 {
		t.Errorf("the message is now %+v, %v", got, err)
	}
	if edits, _ := st.Edits(ctx, msg.ID); len(edits) != 0 {
		t.Errorf("it has earlier versions: %+v", edits)
	}

	// An edit that worked stays, and a late refusal of something else does not touch it.
	c.refuse = nil
	if err = m.Edit(ctx, chat, msg, "Bye"); err != nil {
		t.Fatal(err)
	}
	eventually(t, "the answer", func() (bool, bool) {
		n := 0
		m.changes.Range(func(any, any) bool { n++; return true })
		return true, n == 0
	})
	if got, _ = st.GetMessage(ctx, msg.ID); got.Text != "Bye" {
		t.Errorf("the edit is gone: %q", got.Text)
	}

	c.refuse = errors.New("too old")
	if err = m.Delete(ctx, chat, got); err != nil {
		t.Fatal(err)
	}
	if r := told(); r.Action != "delete" || r.MessageID != msg.ID {
		t.Errorf("told %+v", r)
	}
}
