package model

// Coder is how a coding agent is doing in a chat, for a network whose chats are the threads of
// one (T3 Code). The app shows it above the message field.
type Coder struct {
	ThreadID string `json:"thread_id"`
	// EnvironmentID names the computer that the agent works on, for a link that opens the thread there.
	EnvironmentID string `json:"environment_id"`
	Project       string `json:"project,omitempty"`
	Branch        string `json:"branch,omitempty"`
	// Status is one of the Coder constants.
	Status string `json:"status"`
	Error  string `json:"error,omitempty"`
	// Control is false when the account may only read.
	Control bool          `json:"control"`
	Settled bool          `json:"settled"`
	Request *CoderRequest `json:"request,omitempty"`
	// Plan is the plan that waits for a yes, in Markdown.
	Plan   string        `json:"plan,omitempty"`
	Queued []CoderQueued `json:"queued"`
	// Held is set when the queue stands still, because somebody stopped the agent.
	Held bool `json:"held,omitempty"`

	Model CoderModel `json:"model"`
	// Access says what the agent may do without asking: approval-required, auto-accept-edits, auto
	// or full-access.
	Access string `json:"access"`
	// Planning is set when the agent only makes a plan and changes nothing.
	Planning bool `json:"planning"`
	// Delivery says what a message does while the agent works: CoderSteer or CoderQueue.
	Delivery string `json:"delivery"`
}

// What a coding agent is doing.
const (
	CoderIdle    = "idle"
	CoderInLine  = "queued"
	CoderWorking = "working"
	CoderWaiting = "waiting" // for an answer or a yes
	CoderDone    = "done"
	CoderStopped = "stopped"
	CoderFailed  = "failed"
)

const (
	CoderSteer = "steer"
	CoderQueue = "queue"
)

// CoderModel is the model of an agent, with the choices that belong to it.
type CoderModel struct {
	Provider string           `json:"provider"`
	Model    string           `json:"model"`
	Options  []CoderSelection `json:"options,omitempty"`
}

// CoderSelection is a choice such as the effort. Value is a string or a boolean.
type CoderSelection struct {
	ID    string `json:"id"`
	Value any    `json:"value"`
}

type CoderQueued struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}

// CoderRequest is what the agent waits for.
type CoderRequest struct {
	ID string `json:"id"`
	// Kind is questions, approval, or elsewhere for what can only be done in T3 Code itself, such as
	// typing a password.
	Kind string `json:"kind"`
	// Prompt and Reason are about an approval: what the agent wants to do.
	Prompt    string          `json:"prompt,omitempty"`
	Reason    string          `json:"reason,omitempty"`
	Decisions []CoderDecision `json:"decisions,omitempty"`
	Questions []CoderQuestion `json:"questions,omitempty"`
}

type CoderDecision struct {
	ID      string `json:"id"` // accept, acceptForSession, acceptAlways, decline or cancel
	Label   string `json:"label"`
	Warning string `json:"warning,omitempty"`
}

type CoderQuestion struct {
	ID       string        `json:"id"`
	Header   string        `json:"header,omitempty"`
	Question string        `json:"question"`
	Options  []CoderOption `json:"options"`
	Multiple bool          `json:"multiple,omitempty"`
	// Own says that another answer than the options can be typed.
	Own      bool `json:"own"`
	Optional bool `json:"optional,omitempty"`
}

type CoderOption struct {
	Value       string `json:"value"`
	Label       string `json:"label"`
	Description string `json:"description,omitempty"`
}

// CoderAction is something to do with an agent. Do says what; the other fields belong to it.
type CoderAction struct {
	// Do is stop, decide, answer, dismiss, settle, unsettle, model, access, planning, delivery, build,
	// send-queued, drop-queued or resume-queue.
	Do string `json:"do"`
	// ID is the request, or the queued message.
	ID       string         `json:"id,omitempty"`
	Decision string         `json:"decision,omitempty"`
	Feedback string         `json:"feedback,omitempty"`
	Answers  map[string]any `json:"answers,omitempty"`
	Model    *CoderModel    `json:"model,omitempty"`
	Access   string         `json:"access,omitempty"`
	Planning bool           `json:"planning,omitempty"`
	Delivery string         `json:"delivery,omitempty"`
}

// CoderChoices is what a new agent can be started with.
type CoderChoices struct {
	// Name is the computer that the agents work on.
	Name      string          `json:"name"`
	Control   bool            `json:"control"`
	Projects  []CoderProject  `json:"projects"`
	Providers []CoderProvider `json:"providers"`
	Model     *CoderModel     `json:"model,omitempty"`
	Access    string          `json:"access"`
	Worktree  bool            `json:"worktree"`
}

type CoderProject struct {
	ID       string      `json:"id"`
	Name     string      `json:"name"`
	Model    *CoderModel `json:"model,omitempty"`
	Worktree *bool       `json:"worktree,omitempty"`
}

type CoderProvider struct {
	ID     string            `json:"id"`
	Name   string            `json:"name"`
	Models []CoderModelEntry `json:"models"`
}

type CoderModelEntry struct {
	ID      string         `json:"id"`
	Name    string         `json:"name"`
	Default bool           `json:"default,omitempty"`
	Options []CoderSetting `json:"options,omitempty"`
}

// CoderSetting is a choice that a model has. Without Choices it is on or off.
type CoderSetting struct {
	ID      string        `json:"id"`
	Name    string        `json:"name"`
	Choices []CoderOption `json:"choices,omitempty"`
	Value   any           `json:"value,omitempty"`
}

// CoderStart is a new agent.
type CoderStart struct {
	Project  string      `json:"project"`
	Text     string      `json:"text"`
	Model    *CoderModel `json:"model"`
	Access   string      `json:"access"`
	Planning bool        `json:"planning"`
	Worktree bool        `json:"worktree"`
	// Key makes a second try of the same start harmless.
	Key string `json:"client_txn_id"`
}
