package snapchat

import (
	"google.golang.org/protobuf/encoding/protowire"
	"maunium.net/go/mautrix/event"
)

// Kinds of message content, as the web client numbers them.
const (
	kindSnap          = 1
	kindChat          = 2
	kindMedia         = 3
	kindShare         = 4
	kindNote          = 5
	kindSticker       = 6
	kindStatus        = 7
	kindLocation      = 8
	kindScreenshot    = 10
	kindScreenRecord  = 11
	kindMissedVideo   = 12
	kindMissedAudio   = 13
	kindLiveLocation  = 14
	kindCreativeTool  = 15
	kindPromptLens    = 20
	kindTinySnap      = 21
	kindBotResponse   = 29
	kindPoll          = 31
	fieldText         = 2
	fieldSnapReply    = 7
	fieldSnapReplyTxt = 11
)

// notices say what is there for content that only Snapchat itself can show. The first one is worded
// the way Atrium recognises a view-once message, see isViewOnceNotice in the bridges package.
var notices = map[int]string{
	kindSnap:         "This Snap can only be viewed once. Open it in Snapchat.",
	kindTinySnap:     "This Snap can only be viewed once. Open it in Snapchat.",
	kindMedia:        "Photo or video. Open Snapchat to see it.",
	kindShare:        "Something was shared. Open Snapchat to see it.",
	kindNote:         "Voice message. Open Snapchat to hear it.",
	kindSticker:      "Sticker. Open Snapchat to see it.",
	kindLocation:     "Location. Open Snapchat to see it.",
	kindLiveLocation: "Location. Open Snapchat to see it.",
	kindScreenshot:   "Took a screenshot of the chat.",
	kindScreenRecord: "Recorded the screen of the chat.",
	kindMissedVideo:  "Missed video call",
	kindMissedAudio:  "Missed voice call",
	kindCreativeTool: "Photo or video. Open Snapchat to see it.",
	kindPromptLens:   "Photo or video. Open Snapchat to see it.",
	kindBotResponse:  "This message can only be seen in Snapchat.",
	kindPoll:         "Poll. Open Snapchat to vote.",
}

// render turns content into text for a chat. ok is false for what does not belong in one, such as
// an internal status, and for kinds that are not known yet.
func render(kind int, content []byte) (text string, typ event.MessageType, ok bool) {
	switch kind {
	case kindChat, kindBotResponse:
		if text = messageText(content); text != "" {
			return text, event.MsgText, true
		}
		return notices[kindBotResponse], event.MsgNotice, true
	case kindShare, kindMedia:
		// An answer to a story can come in as one of these, with the words next to it.
		if text = messageText(content); text != "" {
			return text, event.MsgText, true
		}
	}
	text, ok = notices[kind]
	return text, event.MsgNotice, ok
}

// messageText finds the words in a chat message or in an answer to a story.
func messageText(content []byte) string {
	if s := string(field(field(content, fieldText), 1)); s != "" {
		return s
	}
	return string(field(field(field(content, fieldSnapReply), fieldSnapReplyTxt), 1))
}

// field returns the first length-delimited field with this number, or nil. The content is encoded
// with protocol buffers, for which Snapchat publishes no definitions.
func field(b []byte, want protowire.Number) []byte {
	for len(b) > 0 {
		num, typ, n := protowire.ConsumeTag(b)
		if n < 0 {
			return nil
		}
		b = b[n:]
		if num == want && typ == protowire.BytesType {
			v, n := protowire.ConsumeBytes(b)
			if n < 0 {
				return nil
			}
			return v
		}
		if n = protowire.ConsumeFieldValue(num, typ, b); n < 0 {
			return nil
		}
		b = b[n:]
	}
	return nil
}
