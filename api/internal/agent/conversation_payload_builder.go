package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"unicode/utf8"

	"github.com/bitmaster-sk/rurdesk/api/internal/constants"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/service"
	"github.com/rs/zerolog/log"
)

// conversationPayload is a turn's stage_execute payload in the making.
type conversationPayload struct {
	run          *model.AgentRun
	task         *model.AgentTask
	conversation *model.AgentConversation
	messages     []*model.AgentConversationMessage
	payload      map[string]any
	bundle       map[string]any
}

// buildConversationPayload builds the turn's stage_execute payload: the history up to the start of the turn,
// the agent, its model and what the kind of conversation adds.
func (r *conversationRun) buildConversationPayload(ctx context.Context, run *model.AgentRun, task *model.AgentTask, runToken string) (map[string]any, error) {
	conversation, err := r.conversationRepo.LoadConversationByRun(ctx, run.IdRun)
	if err != nil {
		return nil, err
	}
	if conversation == nil {
		return nil, fmt.Errorf("run %d has no conversation", run.IdRun)
	}
	agentUser, err := r.userRepo.LoadUser(ctx, run.IdUserAgent)
	if err != nil {
		return nil, fmt.Errorf("loading agent user: %w", err)
	}
	since := task.CreatedAt
	if task.StartedAt != nil {
		since = *task.StartedAt
	}
	messages, err := r.conversationRepo.LoadMessagesUntil(ctx, conversation.IdConversation, since)
	if err != nil {
		return nil, err
	}
	thread, isTruncated, err := chatThread(messages, constants.ChatHistoryMaxBytes)
	if err != nil {
		return nil, err
	}
	bundle := map[string]any{
		"agent":            agentUser,
		"reviewThread":     thread,
		"historyTruncated": isTruncated,
	}
	payload := map[string]any{
		"idTask":        task.IdTask,
		"stage":         task.Stage,
		"attemptNo":     task.AttemptNo,
		"stagePlan":     run.StagePlan,
		"contextBundle": bundle,
		"runToken":      runToken,
	}
	if err := r.addTurnConfig(ctx, payload, run, task, conversation); err != nil {
		return nil, err
	}
	turn := &conversationPayload{run: run, task: task, conversation: conversation, messages: messages, payload: payload, bundle: bundle}
	if err := r.rules.addContext(ctx, turn); err != nil {
		return nil, err
	}
	return payload, nil
}

// addTurnConfig adds the model and the effort of the conversation as they are now, or their defaults, and
// records them on the task. A model the gateway no longer offers is replaced by the default one.
func (r *conversationRun) addTurnConfig(ctx context.Context, payload map[string]any, run *model.AgentRun, task *model.AgentTask, conversation *model.AgentConversation) error {
	gateway, err := r.agentGwRepo.LoadByAgentUser(ctx, run.IdUserAgent)
	if err != nil {
		return fmt.Errorf("loading gateway: %w", err)
	}
	if gateway == nil {
		return fmt.Errorf("no gateway configured for agent %d", run.IdUserAgent)
	}
	chatModel := conversation.Model
	if chatModel != nil && !gateway.IsSupportedModel(*chatModel) {
		log.Warn().Int64("idTask", task.IdTask).Str("requested", *chatModel).Msg("chat model no longer offered by the gateway, falling back to the default")
		chatModel = nil
	}
	usedModel := chatModel
	if usedModel == nil {
		usedModel = r.agentTaskConfig.ModelDefault(gateway)
	}
	if usedModel != nil {
		payload["model"] = *usedModel
	}
	efforts, err := r.agentTaskConfig.LoadModelEfforts(ctx, gateway)
	if err != nil {
		return err
	}
	effort := conversation.Effort
	if effort == nil {
		effort = r.agentTaskConfig.ChatEffortDefault(gateway).Effort
	}
	effort, isEffortConfirmed := service.ResolveEffort(efforts, usedModel, effort)
	if effort != nil {
		payload["effort"] = *effort
		payload["isEffortConfirmed"] = isEffortConfirmed
	}
	if err := r.taskRepo.SetChatConfig(ctx, task.IdTask, usedModel, effort); err != nil {
		return err
	}
	task.Model, task.Effort = usedModel, effort
	return nil
}

// chatThread keeps the newest messages whose JSON fits in maxBytes, oldest first, and reports whether
// older ones were dropped. A body over ChatMessageMaxBytes is cut and report content is left out.
func chatThread(messages []*model.AgentConversationMessage, maxBytes int) ([]json.RawMessage, bool, error) {
	kept := make([]json.RawMessage, 0, len(messages))
	size := 0
	for i := len(messages) - 1; i >= 0; i-- {
		encoded, err := json.Marshal(capChatMessage(messages[i], constants.ChatMessageMaxBytes))
		if err != nil {
			return nil, false, fmt.Errorf("encoding conversation message %d: %w", messages[i].IdMessage, err)
		}
		if size+len(encoded) > maxBytes {
			slices.Reverse(kept)
			return kept, true, nil
		}
		size += len(encoded)
		kept = append(kept, encoded)
	}
	slices.Reverse(kept)
	return kept, false, nil
}

// capChatMessage returns a copy without report content and with the body cut to maxBytes on a rune
// boundary, plus a marker saying how much was left out.
func capChatMessage(message *model.AgentConversationMessage, maxBytes int) *model.AgentConversationMessage {
	if message.Definition != nil || message.ReportUpdateAt != nil {
		bare := *message
		bare.Definition, bare.ReportUpdateAt = nil, nil
		message = &bare
	}
	if len(message.Body) <= maxBytes {
		return message
	}
	cut := maxBytes
	for cut > 0 && !utf8.RuneStart(message.Body[cut]) {
		cut--
	}
	capped := *message
	capped.Body = fmt.Sprintf("%s\n\n[message truncated: %d of %d bytes omitted]",
		message.Body[:cut], len(message.Body)-cut, len(message.Body))
	return &capped
}
