package agent

import "slices"

// Level is how much an agent may do. Each level includes the ones before it.
type Level string

const (
	// LevelAccounts is the list of accounts, and asking to add or remove one.
	LevelAccounts Level = "accounts"
	// LevelRead adds reading: chats, messages, contacts and settings.
	LevelRead Level = "read"
	// LevelAsk adds every change. What other people can notice waits for a yes in the app.
	LevelAsk Level = "ask"
	// LevelFull is LevelAsk without the questions.
	LevelFull Level = "full"
)

var levels = []Level{LevelAccounts, LevelRead, LevelAsk, LevelFull}

// Valid says whether l is one of the levels.
func (l Level) Valid() bool { return slices.Contains(levels, l) }

// Includes says whether l allows what needs the level other.
func (l Level) Includes(other Level) bool {
	return l.Valid() && slices.Index(levels, l) >= slices.Index(levels, other)
}
