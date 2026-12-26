package t3code

import (
	"encoding/json"
	"time"
)

// The shapes below are the parts that Atrium reads of the protocol between T3 Code and its own apps,
// version 2: https://github.com/pingdotgg/t3code, packages/contracts/src/orchestrationV2.ts.

const protocolVersion = 2

type environment struct {
	ID       string `json:"environmentId"`
	Label    string `json:"label"`
	Protocol int    `json:"orchestrationProtocolVersion"`
}

type lineage struct {
	Relation     string `json:"relationshipToParent"`
	SideChat     bool   `json:"sideChat"`
	WorkflowStep bool   `json:"workflowStep"`
}

type selection struct {
	ID    string `json:"id"`
	Value any    `json:"value"`
}

type modelSelection struct {
	Instance string      `json:"instanceId"`
	Model    string      `json:"model"`
	Options  []selection `json:"options,omitempty"`
}

type pendingRequest struct {
	ID       string `json:"id"`
	Kind     string `json:"kind"`
	UserOnly bool   `json:"userOnly"`
}

// shellThread is a thread in the list.
type shellThread struct {
	ID            string          `json:"id"`
	Project       string          `json:"projectId"`
	Title         string          `json:"title"`
	Branch        string          `json:"branch"`
	Lineage       lineage         `json:"lineage"`
	DelegatedFrom json.RawMessage `json:"delegatedFrom"`
	Model         modelSelection  `json:"modelSelection"`
	RuntimeMode   string          `json:"runtimeMode"`
	Interaction   string          `json:"interactionMode"`
	ActiveRun     string          `json:"activeRunId"`
	LatestRun     string          `json:"latestRunId"`
	Status        string          `json:"status"`
	Pending       *pendingRequest `json:"pendingRuntimeRequest"`
	LastError     string          `json:"lastError"`
	PlanReady     bool            `json:"hasActionableProposedPlan"`
	UpdatedAt     time.Time       `json:"updatedAt"`
	ArchivedAt    *time.Time      `json:"archivedAt"`
	DeletedAt     *time.Time      `json:"deletedAt"`
	Settled       string          `json:"settledOverride"`
	SnoozedUntil  *time.Time      `json:"snoozedUntil"`
	PinnedAt      *time.Time      `json:"pinnedAt"`
	VisitedAt     *time.Time      `json:"lastVisitedAt"`
}

type project struct {
	ID         string          `json:"id"`
	Title      string          `json:"title"`
	Model      *modelSelection `json:"defaultModelSelection"`
	EnvMode    string          `json:"defaultThreadEnvMode"`
	ArchivedAt *time.Time      `json:"archivedAt"`
	PinnedAt   *time.Time      `json:"pinnedAt"`
}

type shellSnapshot struct {
	Sequence int64         `json:"snapshotSequence"`
	EventLog string        `json:"eventLogId"`
	Projects []project     `json:"projects"`
	Threads  []shellThread `json:"threads"`
	Archived []shellThread `json:"archivedThreads"`
}

// shellItem is a change of the list.
type shellItem struct {
	Kind      string         `json:"kind"`
	Snapshot  *shellSnapshot `json:"snapshot"`
	Thread    *shellThread   `json:"thread"`
	ThreadID  string         `json:"threadId"`
	Deleted   bool           `json:"deleted"`
	Project   *project       `json:"project"`
	ProjectID string         `json:"projectId"`
}

type run struct {
	ID          string         `json:"id"`
	Model       modelSelection `json:"modelSelection"`
	Ordinal     int            `json:"ordinal"`
	Status      string         `json:"status"`
	Message     string         `json:"userMessageId"`
	QueueHeld   bool           `json:"queueHeld"`
	CompletedAt *time.Time     `json:"completedAt"`
}

type attachment struct {
	Type string `json:"type"`
	ID   string `json:"id"`
	Name string `json:"name"`
	Mime string `json:"mimeType"`
	Size int64  `json:"sizeBytes"`
}

type message struct {
	ID           string          `json:"id"`
	Run          string          `json:"runId"`
	Role         string          `json:"role"`
	CreatedBy    string          `json:"createdBy"`
	Notification json.RawMessage `json:"notification"`
	Script       bool            `json:"workflowScript"`
	Text         string          `json:"text"`
	Attachments  []attachment    `json:"attachments"`
	Streaming    bool            `json:"streaming"`
	CreatedAt    time.Time       `json:"createdAt"`
	UpdatedAt    time.Time       `json:"updatedAt"`
}

type runtimeRequest struct {
	ID         string `json:"id"`
	Kind       string `json:"kind"`
	Status     string `json:"status"`
	Capability struct {
		Type string `json:"type"`
	} `json:"responseCapability"`
	CreatedAt time.Time `json:"createdAt"`
}

type question struct {
	ID       string `json:"id"`
	Header   string `json:"header"`
	Question string `json:"question"`
	Options  []struct {
		Label       string  `json:"label"`
		Description string  `json:"description"`
		Value       *string `json:"value"`
	} `json:"options"`
	Multiple bool  `json:"multiSelect"`
	Own      *bool `json:"allowCustomAnswer"`
	Required *bool `json:"required"`
}

type approvalOption struct {
	Decision string `json:"decision"`
	Label    string `json:"label"`
	Warning  string `json:"warning"`
}

// turnItem is a step in the work of an agent. Only what a person has to see is read.
type turnItem struct {
	ID        string           `json:"id"`
	Type      string           `json:"type"`
	Run       string           `json:"runId"`
	Request   string           `json:"requestId"`
	Ordinal   int64            `json:"ordinal"`
	Message   string           `json:"messageId"`
	CreatedBy string           `json:"createdBy"`
	Text      string           `json:"text"`
	Files     []attachment     `json:"attachments"`
	Prompt    string           `json:"prompt"`
	Reason    string           `json:"reason"`
	Questions []question       `json:"questions"`
	Options   []approvalOption `json:"options"`
	Plan      string           `json:"planId"`
	Markdown  string           `json:"markdown"`
	Streaming bool             `json:"streaming"`
	Failure   *struct {
		Message string `json:"message"`
	} `json:"failure"`
	StartedAt   *time.Time `json:"startedAt"`
	CompletedAt *time.Time `json:"completedAt"`
	UpdatedAt   time.Time  `json:"updatedAt"`
}

// projection is all that is known of a thread.
type projection struct {
	Runs     []run            `json:"runs"`
	Requests []runtimeRequest `json:"runtimeRequests"`
	Messages []message        `json:"messages"`
	Items    []turnItem       `json:"turnItems"`
}

type threadSnapshot struct {
	Projection projection `json:"projection"`
	Cursor     string     `json:"historyCursor"`
	More       bool       `json:"hasMoreHistory"`
}

// historyPage is older work of a thread.
type historyPage struct {
	Items []struct {
		Item turnItem `json:"item"`
	} `json:"items"`
	Next string `json:"nextCursor"`
	More bool   `json:"hasMoreHistory"`
}

// threadItem is a change in a thread that is followed live.
type threadItem struct {
	Kind       string     `json:"kind"`
	Projection projection `json:"projection"`
	Event      struct {
		Type    string          `json:"type"`
		Payload json.RawMessage `json:"payload"`
	} `json:"event"`

	// A piece of a text that is being written.
	Target string `json:"target"`
	ID     string `json:"id"`
	Mirror string `json:"mirrorItemId"`
	Offset int    `json:"offset"`
	Chunk  string `json:"chunk"`
	Done   bool   `json:"done"`
}

// config is the part of server.getConfig with the models.
type config struct {
	Providers []struct {
		Instance string `json:"instanceId"`
		Name     string `json:"displayName"`
		Driver   string `json:"driver"`
		Enabled  bool   `json:"enabled"`
		Models   []struct {
			Slug         string `json:"slug"`
			Name         string `json:"name"`
			Default      bool   `json:"isDefault"`
			Capabilities *struct {
				Options []struct {
					ID      string `json:"id"`
					Label   string `json:"label"`
					Type    string `json:"type"`
					Current any    `json:"currentValue"`
					Options []struct {
						ID      string `json:"id"`
						Label   string `json:"label"`
						About   string `json:"description"`
						Default bool   `json:"isDefault"`
					} `json:"options"`
				} `json:"optionDescriptors"`
			} `json:"capabilities"`
		} `json:"models"`
	} `json:"providers"`
	Settings struct {
		Model    *modelSelection `json:"defaultModelSelection"`
		Runtime  string          `json:"defaultRuntimeMode"`
		Worktree string          `json:"defaultThreadEnvMode"`
	} `json:"settings"`
}

// running says whether the agent is busy, or will be by itself.
func running(status string) bool {
	switch status {
	case "preparing", "queued", "starting", "running", "waiting":
		return true
	}
	return false
}

// own says whether a thread is one of the person, and not of an agent that another agent started.
func (t *shellThread) own() bool {
	return t.Lineage.Relation != "subagent" && !t.Lineage.SideChat && !t.Lineage.WorkflowStep && empty(t.DelegatedFrom)
}

// open says whether a thread is still on the list of T3 Code: at work, or done and not put away.
func (t *shellThread) open(now time.Time) bool {
	return t.DeletedAt == nil && t.ArchivedAt == nil && t.Settled != "settled" &&
		(t.SnoozedUntil == nil || !t.SnoozedUntil.After(now))
}

func empty(raw json.RawMessage) bool { return len(raw) == 0 || string(raw) == "null" }
