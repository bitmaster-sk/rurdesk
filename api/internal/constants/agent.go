package constants

import (
	"slices"
	"time"
)

// DefaultMergePollInterval is how often linked pull requests are checked when MERGE_POLL_INTERVAL is unset or unparseable.
const DefaultMergePollInterval = 60 * time.Second

const (
	PhaseQueued           = "queued"
	PhaseInProgress       = "in_progress"
	PhaseAwaitingInput    = "awaiting_input"
	PhaseAwaitingApproval = "awaiting_approval"
	PhasePrOpen           = "pr_open"
	PhaseDone             = "done"
	PhaseFailed           = "failed"
	PhaseCancelled        = "cancelled"
)

const (
	StagePickup             = "pickup"
	StageBrainstorming      = "brainstorming"
	StageDesign             = "design"
	StageImplementationPlan = "implementation_plan"
	StageImplementation     = "implementation"
	StageReleaseNotes       = "release_notes"
	StageChat               = "chat"
	StageReport             = "report"
)

const (
	RunKindIssue        = "issue"
	RunKindReleaseNotes = "release_notes"
	RunKindChat         = "chat"
	RunKindReport       = "report"
)

// PrivateRunKinds are the kinds of run only their owner sees: nobody else gets their run
// notices, overview entry, thinking or wiki reads. A person waits for their answer, so their queued
// runs go before the others.
var PrivateRunKinds = []string{RunKindChat, RunKindReport}

func IsPrivateRunKind(kind string) bool {
	return slices.Contains(PrivateRunKinds, kind)
}

const (
	TaskStatusPending   = "pending"
	TaskStatusActive    = "active"
	TaskStatusCompleted = "completed"
	TaskStatusFailed    = "failed"
	TaskStatusCancelled = "cancelled"
)

const (
	StageOutcomeOutputSubmitted = "output_submitted"
	StageOutcomeQuestionAsked   = "question_asked"
	StageOutcomeNoActionNeeded  = "no_action_needed"
	StageOutcomeErrored         = "errored"
)

const (
	ActorTypeUser    = "user"
	ActorTypeAgent   = "agent"
	ActorTypeGateway = "gateway"
	ActorTypeSystem  = "system"
)

const RunEventModelFallback = "model_fallback"

// Reasons of run events that tell apart phase changes with the same phases.
const (
	RunEventApproved            = "approved"
	RunEventPrOpened            = "PR opened"
	RunEventFeedbackSent        = "feedback_sent"
	RunEventCompleteStagePrefix = "complete_stage:"
)

const (
	AgentActivityStarted         = "started"
	AgentActivityStageCompleted  = "stage_completed"
	AgentActivityWaitingAnswer   = "waiting_answer"
	AgentActivityWaitingApproval = "waiting_approval"
	AgentActivityApproved        = "approved"
	AgentActivityFeedbackSent    = "feedback_sent"
	AgentActivityQueued          = "queued"
	AgentActivityResumed         = "resumed"
	AgentActivityPrReady         = "pr_ready"
	AgentActivityPrMerged        = "pr_merged"
	AgentActivityPrClosed        = "pr_closed"
	AgentActivityDone            = "done"
	AgentActivityFailed          = "failed"
	AgentActivityCancelled       = "cancelled"
	AgentActivityOther           = "other"
)

const MaxAgentTurns = 10000

const (
	EffortLow    = "low"
	EffortMedium = "medium"
	EffortHigh   = "high"
	EffortMax    = "max"
)

// The oneof binding tags must list the same values.
var Efforts = []string{EffortLow, EffortMedium, EffortHigh, EffortMax}

func IsEffort(effort string) bool {
	return slices.Contains(Efforts, effort)
}

// StageDefaultsAll keys the default effort that covers every stage and the chat without their own.
const StageDefaultsAll = "default"

const (
	EffortSourceAgent = "agent"
	EffortSourceModel = "model"
)

type StageDef struct {
	Name      string
	Skippable bool
}

// StageDefinitions is the canonical stage order. The skippable flag is materialized
// into agent_run.stage_plan at insert time and shipped to the gateway in the
// stage_execute event.
var StageDefinitions = []StageDef{
	{Name: StagePickup, Skippable: false},
	{Name: StageBrainstorming, Skippable: true},
	{Name: StageDesign, Skippable: true},
	{Name: StageImplementationPlan, Skippable: true},
	{Name: StageImplementation, Skippable: false},
}

type RunKindDef struct {
	Name   string
	Stages []StageDef
}

var RunKinds = []RunKindDef{
	{Name: RunKindIssue, Stages: StageDefinitions},
	{Name: RunKindReleaseNotes, Stages: []StageDef{
		{Name: StagePickup, Skippable: false},
		{Name: StageReleaseNotes, Skippable: false},
	}},
}

func StagesOfKind(kind string) []StageDef {
	for _, def := range RunKinds {
		if def.Name == kind {
			return def.Stages
		}
	}
	return StageDefinitions
}

var ShortWorkflowSkippedStages = []string{StageDesign, StageImplementationPlan}

// Once any of these stages is dispatched, switching the workflow length would
// rewrite a stage the agent already ran or skipped.
var ShortWorkflowLockingStages = []string{StageDesign, StageImplementationPlan, StageImplementation}

// Pickup is absent: no prompt is rendered for it, so a skill attached there
// would never reach an agent.
var SkillStages = collectSkillStages()

func collectSkillStages() []string {
	var stages []string
	for _, kind := range RunKinds {
		for _, def := range kind.Stages {
			if def.Name != StagePickup && !slices.Contains(stages, def.Name) {
				stages = append(stages, def.Name)
			}
		}
	}
	return stages
}

func IsSkillStage(stage string) bool {
	for _, skillStage := range SkillStages {
		if skillStage == stage {
			return true
		}
	}
	return false
}

var TerminalPhases = map[string]bool{
	PhaseDone:      true,
	PhaseFailed:    true,
	PhaseCancelled: true,
}

var PassivePhases = map[string]bool{
	PhaseAwaitingInput:    true,
	PhaseAwaitingApproval: true,
	PhasePrOpen:           true,
}

var HeartbeatTaskStatuses = map[string]bool{
	TaskStatusActive: true,
}

// Task failure reasons stamped by infrastructure recovery paths, not the agent
// itself — these mark a task orphaned by a restart, not a genuine agent/dispatch error.
const (
	FailReasonCrashRecovery  = "crash_recovery"  // stamped by the removed API-startup blanket-fail; such tasks still reconcile
	FailReasonHeartbeatStale = "heartbeat_stale" // no heartbeat within the sweep window
	FailReasonGatewayRestart = "gateway_restart" // gateway (re)start ReportRecovered
)

// FailReasonDispatchFailed marks a task whose payload could not be built or delivered to the gateway.
const FailReasonDispatchFailed = "dispatch_failed"

// RecoverableFailReasons are error_reasons for which a late complete_stage from a
// still-live gateway is reconciled instead of rejected. heartbeat_stale is
// deliberately excluded — that's a genuinely wedged agent, handled via Continue/Restart.
var RecoverableFailReasons = map[string]bool{
	FailReasonCrashRecovery:  true,
	FailReasonGatewayRestart: true,
}

// RecoverableFailReasonList is RecoverableFailReasons as a slice, for SQL ANY($n).
var RecoverableFailReasonList = []string{FailReasonCrashRecovery, FailReasonGatewayRestart}

const AgentRunHeader = "X-Rurdesk-Run"

// RunTokenLifetime bounds a run token even when its attempt never ends cleanly.
const RunTokenLifetime = 24 * time.Hour

// StaleHeartbeatAge is the silence after which a running attempt counts as not responding.
const StaleHeartbeatAge = 5 * time.Minute

// States of an agent. Waiting means waiting for a person; Queued means that work
// waits for the agent.
const (
	AgentStateIdle          = "idle"
	AgentStateWorking       = "working"
	AgentStateWaiting       = "waiting"
	AgentStateWaitingOthers = "waiting_others"
	AgentStateQueued        = "queued"
	AgentStateFailed        = "failed"
	AgentStateOffline       = "offline"
)

// States of a run in the list of runs. Paused means that its issue is no longer
// assigned to the agent, Closed that the issue ended while the run waited for a person,
// Answered that the agent ended its turn in a conversation, which the next message reopens.
const (
	RunStateWorking   = AgentStateWorking
	RunStateWaiting   = AgentStateWaiting
	RunStateQueued    = AgentStateQueued
	RunStatePaused    = "paused"
	RunStateClosed    = "closed"
	RunStateDone      = PhaseDone
	RunStateFailed    = PhaseFailed
	RunStateCancelled = PhaseCancelled
	RunStateAnswered  = "answered"
)

const (
	RunViewActive   = "active"
	RunViewFinished = "finished"
)

// RunStatesByView are the states a run of each view can have. Active runs are listed in the order of theirs.
var RunStatesByView = map[string][]string{
	RunViewActive:   {RunStateWorking, RunStateQueued, RunStateWaiting, RunStatePaused, RunStateClosed},
	RunViewFinished: {RunStateDone, RunStateAnswered, RunStateFailed, RunStateCancelled},
}

// AllRunKinds are the kinds of run, private ones included.
var AllRunKinds = []string{RunKindIssue, RunKindReleaseNotes, RunKindChat, RunKindReport}

// Reasons why a run waits for a person.
const (
	WaitReasonAnswer   = "answer"
	WaitReasonApproval = "approval"
	WaitReasonMerge    = "merge"
	WaitReasonPrClosed = "pr_closed"
)
