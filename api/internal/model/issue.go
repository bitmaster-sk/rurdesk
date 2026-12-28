package model

import (
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/timeutil"
)

type Issue struct {
	IdIssue          int64          `json:"idIssue" db:"id_issue"`
	IdIssuePublic    int64          `json:"idIssuePublic" db:"id_issue_public"`
	IdProject        int64          `json:"idProject" db:"id_project"`
	IdState          *int64         `json:"idState" db:"id_state"`
	IdSeverity       *int64         `json:"idSeverity" db:"id_severity"`
	IdIssueType      *int64         `json:"idIssueType" db:"id_issue_type"`
	Title            string         `json:"title" db:"title"`
	Description      string         `json:"description" db:"description"`
	CreateAt         time.Time      `json:"createAt" db:"create_at"`
	UpdateAt         time.Time      `json:"updateAt" db:"update_at"`
	CreateBy         int64          `json:"createBy" db:"create_by"`
	UpdateBy         int64          `json:"updateBy" db:"update_by"`
	AssignedTo       *int64         `json:"assignedTo" db:"assigned_to"`
	Tracked          int64          `json:"tracked" db:"tracked"`
	Estimated        int64          `json:"estimated" db:"estimated"`
	ScheduledAt      *time.Time     `json:"scheduledAt" db:"scheduled_at"`
	QualityScore     *int           `json:"qualityScore" db:"quality_score"`
	IdempotencyKey   *string        `json:"-" db:"-"`
	IdGitIntegration *int64         `json:"idGitIntegration,omitempty" db:"id_git_integration"`
	MrId             *string        `json:"mrId,omitempty"             db:"mr_id"`
	RelationCount    int            `json:"relationCount"              db:"relation_count"`
	GanttRank        *string        `json:"ganttRank"                 db:"gantt_rank"`
	IdSprint         *int64         `json:"idSprint"                  db:"id_sprint"`
	Points           *int           `json:"points"                    db:"points"`
	CarryoverCount   int            `json:"carryoverCount"            db:"carryover_count"`
	IsSummary        bool           `json:"isSummary"                 db:"is_summary"`
	RollupEstimated  *int64         `json:"rollupEstimated"           db:"rollup_estimated"`
	RollupTracked    *int64         `json:"rollupTracked"             db:"rollup_tracked"`
	BacklogChildren  int            `json:"backlogChildren"           db:"backlog_children"`
	IdsTag           []int64        `json:"idsTag"                    db:"ids_tag"`
	CustomFields     map[string]any `json:"customFields,omitempty" db:"-"`
}

func (i *Issue) ChangesSchedule(scheduledAt Optional[time.Time], estimated Optional[int64]) bool {
	if scheduledAt.IsDefined && !timeutil.PtrEqual(scheduledAt.Value, i.ScheduledAt) {
		return true
	}
	return estimated.IsDefined && estimated.OrElse(0) != i.Estimated
}

func (i *Issue) RollupInputsDiffer(other *Issue) bool {
	return !timeutil.PtrEqual(i.ScheduledAt, other.ScheduledAt) || i.Estimated != other.Estimated || i.Tracked != other.Tracked
}
