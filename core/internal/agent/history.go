package agent

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"
)

// Older messages, and the files in them.

// historyBreath is the pause between two batches: a network may take many questions at once for
// abuse. A variable for the tests.
var historyBreath = 2 * time.Second

// historyEmpty is how many batches in a row may bring nothing before it stops.
const historyEmpty = 3

var (
	fileKind = need(oneOf(text("kind", "\"media\" is photos and videos, \"files\" is documents and music, \"links\" is messages with a link."), "media", "files", "links"))
	someChat = text("chat_id", "Only this chat. The id from list_chats or search.")
	cursor   = text("cursor", "next_cursor of the previous answer.")
)

// loadHistory gets one batch of older messages, or goes on as far as was asked.
func loadHistory(ctx context.Context, c *client, a args) (any, error) {
	chat := a.str("chat_id")
	until, _ := a["until"].(int64)
	onwards := ctx
	if !c.patient {
		// The first batch gets all the time there is. The next ones stop in time to tell what came in.
		var cancel context.CancelFunc
		onwards, cancel = context.WithTimeout(ctx, waitMCP)
		defer cancel()
	}
	var added, was int64
	empty, note := 0, ""
	for turn, first := ctx, true; ; turn, first = onwards, false {
		out, err := c.call(turn, "POST", path("/chats/%s/history", chat), nil)
		if err != nil && first {
			return nil, err
		}
		batch, _ := out.(map[string]any)
		n, _ := batch["added"].(json.Number)
		got, _ := n.Int64()
		added += got
		more := err != nil || batch["more"] == true
		if err != nil && onwards.Err() == nil {
			note = "It stopped early: " + err.Error()
		}
		oldest, oldestErr := oldestIn(ctx, c, chat)
		if oldestErr != nil {
			return nil, oldestErr
		}
		if empty++; got > 0 || oldest != was {
			empty = 0
		}
		was = oldest
		if err == nil && more && empty >= historyEmpty {
			note = "The network keeps saying that there is more, but nothing comes in. Try again later."
		}
		enough := !a.flag("all") && (until == 0 || oldest > 0 && oldest <= until)
		if note != "" || err != nil || !more || enough || !rest(onwards, historyBreath) {
			result := map[string]any{"added": added, "more": more, "oldest_at": json.Number(fmt.Sprint(oldest))}
			if note != "" {
				result["note"] = note
			}
			return result, nil
		}
	}
}

func rest(ctx context.Context, d time.Duration) bool {
	select {
	case <-ctx.Done():
		return false
	case <-time.After(d):
		return true
	}
}

// oldestIn is the time of the first message of a chat that is here; 0 when there is none.
func oldestIn(ctx context.Context, c *client, chat string) (int64, error) {
	out, err := c.call(ctx, "GET", query("/messages", "chat_ids", chat, "after", "1", "limit", "1"), nil)
	if err != nil {
		return 0, err
	}
	page, _ := out.(map[string]any)
	list, _ := page["messages"].([]any)
	if len(list) == 0 {
		return 0, nil
	}
	first, _ := list[0].(map[string]any)
	n, _ := first["timestamp"].(json.Number)
	return n.Int64()
}

func filesQuery(a args, limit int) string {
	return query("/shared", "kind", a.str("kind"), "chat_ids", a.str("chat_id"), "q", a.str("query"), "network", a.str("network"),
		"limit", fmt.Sprint(a.num("limit", limit)), "cursor", a.str("cursor"))
}

// fetchFiles asks for every file on one page of the list that can still come in.
func fetchFiles(ctx context.Context, c *client, a args) (any, error) {
	if a.str("kind") == "links" {
		return nil, errors.New("links have no files to fetch: kind is media or files")
	}
	if n := a.num("limit", 20); n < 1 || n > 50 {
		return nil, errors.New("limit is 1 to 50")
	}
	out, err := c.call(ctx, "GET", filesQuery(a, 20), nil)
	if err != nil {
		return nil, err
	}
	page, _ := out.(map[string]any)
	list, _ := page["messages"].([]any)
	asked, here, coming, failed := 0, 0, 0, 0
	problem := ""
	for _, v := range list {
		msg, _ := v.(map[string]any)
		files, _ := msg["attachments"].([]any)
		for _, f := range files {
			file, _ := f.(map[string]any)
			state, ref := asString(file["state"]), asString(file["retry_ref"])
			switch {
			case state == "":
				here++
			case state == "queued":
				coming++
			case ref == "" || !slices.Contains([]string{"on_demand", "failed"}, state):
				failed++ // gone, too large or no room on the disk
			default:
				if _, err := c.call(ctx, "POST", path("/messages/%s/retry-media", asString(msg["id"])), map[string]any{"ref": ref}); err != nil {
					failed++
					problem = err.Error()
					if ctx.Err() != nil {
						return nil, err
					}
					continue
				}
				asked++
			}
		}
	}
	result := map[string]any{"asked": asked, "here": here, "coming": coming, "not_possible": failed, "next_cursor": page["next_cursor"]}
	if problem != "" {
		result["note"] = problem
	}
	return result, nil
}
