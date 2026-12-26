package repository

import (
	"context"
	"errors"
	"fmt"

	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type IssueRelationRepository struct {
	pool *pgxpool.Pool
}

func NewIssueRelationRepository(pool *pgxpool.Pool) *IssueRelationRepository {
	return &IssueRelationRepository{pool: pool}
}

// labelFor returns the human-readable label and its inverse for a given relation.
func labelFor(relationType string, relationSubType *string, direction string) (label, inverseLabel string) {
	switch relationType {
	case model.RelationTypeHierarchy:
		// Label is the linked issue's role relative to the current one: outbound means
		// current is the parent, inbound means current is the child.
		if direction == model.RelationDirectionOutbound {
			return "child", "parent"
		}
		return "parent", "child"
	case model.RelationTypeSchedule:
		sub := ""
		if relationSubType != nil {
			sub = *relationSubType
		}
		switch sub {
		case model.RelationSubTypeFinishToStart:
			if direction == model.RelationDirectionOutbound {
				return "schedules", "scheduled_by"
			}
			return "scheduled_by", "schedules"
		case model.RelationSubTypeStartToStart:
			return "starts_with", "starts_with"
		case model.RelationSubTypeFinishToFinish:
			return "finishes_with", "finishes_with"
		case model.RelationSubTypeStartToFinish:
			if direction == model.RelationDirectionOutbound {
				return "triggers_end_of", "end_triggered_by"
			}
			return "end_triggered_by", "triggers_end_of"
		}
	case model.RelationTypeDuplicates:
		return "duplicates", "duplicates"
	case model.RelationTypeRelatesTo:
		return "relates_to", "relates_to"
	}
	return relationType, relationType
}

func relationViewSelect(direction, where string) string {
	return fmt.Sprintf(`
		SELECT
			r.id_project,
			r.id_issue_relation,
			r.relation_type,
			r.relation_sub_type,
			r.lag_minutes,
			'%s'               AS direction,
			fi.id_issue_public AS from_public,
			fi.title           AS from_title,
			fi.id_severity     AS from_id_severity,
			fi.id_state        AS from_id_state,
			fi.assigned_to     AS from_assigned_to,
			fi.update_at       AS from_update_at,
			fiq.score          AS from_quality_score,
			ti.id_issue_public AS to_public,
			ti.title           AS to_title,
			ti.id_severity     AS to_id_severity,
			ti.id_state        AS to_id_state,
			ti.assigned_to     AS to_assigned_to,
			ti.update_at       AS to_update_at,
			tiq.score          AS to_quality_score,
			r.created_at,
			r.created_by
		FROM
			issues.issue_relation r
			JOIN  issues.issue         fi  ON fi.id_issue  = r.id_issue_from
			JOIN  issues.issue         ti  ON ti.id_issue  = r.id_issue_to
			LEFT JOIN issues.issue_quality fiq ON fiq.id_issue = r.id_issue_from
			LEFT JOIN issues.issue_quality tiq ON tiq.id_issue = r.id_issue_to
		WHERE
			%s
	`, direction, where)
}

// relationViewQuery returns the outbound and inbound views of the matching relations.
func relationViewQuery(outboundWhere, inboundWhere string) string {
	return relationViewSelect(model.RelationDirectionOutbound, outboundWhere) +
		" UNION ALL " +
		relationViewSelect(model.RelationDirectionInbound, inboundWhere)
}

func (r *IssueRelationRepository) queryRelationViews(ctx context.Context, q string, args ...any) ([]*model.ReadIssueRelationRes, error) {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, q, args...)
	if err != nil {
		return nil, fmt.Errorf("querying relations: %w", err)
	}
	defer rows.Close()

	views := []*model.ReadIssueRelationRes{}
	for rows.Next() {
		view := &model.ReadIssueRelationRes{}
		if err := rows.Scan(
			&view.IdProject, &view.IdIssueRelation, &view.RelationType, &view.RelationSubType, &view.LagMinutes,
			&view.Direction,
			&view.From.IdIssuePublic, &view.From.Title, &view.From.IdSeverity, &view.From.IdState,
			&view.From.AssignedTo, &view.From.UpdateAt, &view.From.QualityScore,
			&view.To.IdIssuePublic, &view.To.Title, &view.To.IdSeverity, &view.To.IdState,
			&view.To.AssignedTo, &view.To.UpdateAt, &view.To.QualityScore,
			&view.CreatedAt, &view.CreatedBy,
		); err != nil {
			return nil, fmt.Errorf("scanning relation: %w", err)
		}
		view.Label, view.InverseLabel = labelFor(view.RelationType, view.RelationSubType, view.Direction)
		views = append(views, view)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating relations: %w", err)
	}
	return views, nil
}

func (r *IssueRelationRepository) LoadRelations(ctx context.Context, f *model.LoadRelationsFilter) ([]*model.ReadIssueRelationRes, error) {
	args := []any{f.IdsProject}
	outboundWhere, inboundWhere := "r.id_project = ANY($1)", "r.id_project = ANY($1)"
	if len(f.IdsIssue) > 0 {
		outboundWhere += " AND r.id_issue_from = ANY($2)"
		inboundWhere += " AND r.id_issue_to = ANY($2)"
		args = append(args, f.IdsIssue)
	}
	// UNION ALL is intentional: each half targets a different indexed column
	// (idx_relation_project_from / _to) for an index scan. An OR on
	// (id_issue_from OR id_issue_to) can't use those and forces a seq/bitmap scan.
	return r.queryRelationViews(ctx, relationViewQuery(outboundWhere, inboundWhere), args...)
}

// LoadRelationById returns both the outbound and inbound views for a single relation row.
func (r *IssueRelationRepository) LoadRelationById(ctx context.Context, idIssueRelation int64) ([]*model.ReadIssueRelationRes, error) {
	const where = "r.id_issue_relation = $1"
	return r.queryRelationViews(ctx, relationViewQuery(where, where), idIssueRelation)
}

func (r *IssueRelationRepository) InsertRelation(ctx context.Context, rel *model.IssueRelation) (*model.IssueRelation, error) {
	db := extctx.GetDb(ctx, r.pool)
	q := `
		INSERT INTO issues.issue_relation
			(id_project, id_issue_from, id_issue_to, relation_type, relation_sub_type, lag_minutes, created_by)
		VALUES
			($1, $2, $3, $4, $5, $6, $7)
		RETURNING id_issue_relation, created_at
	`
	err := db.QueryRow(ctx, q,
		rel.IdProject, rel.IdIssueFrom, rel.IdIssueTo,
		rel.RelationType, rel.RelationSubType, rel.LagMinutes, rel.CreatedBy,
	).Scan(&rel.IdIssueRelation, &rel.CreatedAt)
	if err != nil {
		return nil, fmt.Errorf("inserting relation: %w", err)
	}
	return rel, nil
}

func (r *IssueRelationRepository) LoadRelation(ctx context.Context, idRelation int64) (*model.IssueRelation, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, `
		SELECT id_issue_relation, id_project, id_issue_from, id_issue_to,
		       relation_type, relation_sub_type, lag_minutes, created_at, created_by
		FROM issues.issue_relation
		WHERE id_issue_relation = $1
	`, idRelation)
	if err != nil {
		return nil, fmt.Errorf("querying relation: %w", err)
	}
	rel, err := pgx.CollectOneRow(rows, pgx.RowToAddrOfStructByName[model.IssueRelation])
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("collecting relation: %w", err)
	}
	return rel, nil
}

func (r *IssueRelationRepository) UpdateRelation(ctx context.Context, idRelation int64, lagMinutes *int64) (*model.IssueRelation, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, `
		UPDATE issues.issue_relation
		SET lag_minutes = $2
		WHERE id_issue_relation = $1
		RETURNING id_issue_relation, id_project, id_issue_from, id_issue_to,
		          relation_type, relation_sub_type, lag_minutes, created_at, created_by
	`, idRelation, lagMinutes)
	if err != nil {
		return nil, fmt.Errorf("updating relation: %w", err)
	}
	rel, err := pgx.CollectOneRow(rows, pgx.RowToAddrOfStructByName[model.IssueRelation])
	if err != nil {
		return nil, fmt.Errorf("collecting updated relation: %w", err)
	}
	return rel, nil
}

// DeleteRelation reports whether the relation still existed.
func (r *IssueRelationRepository) DeleteRelation(ctx context.Context, idRelation, idProject int64) (bool, error) {
	db := extctx.GetDb(ctx, r.pool)
	tag, err := db.Exec(ctx,
		`DELETE FROM issues.issue_relation WHERE id_issue_relation = $1 AND id_project = $2`,
		idRelation, idProject,
	)
	if err != nil {
		return false, fmt.Errorf("deleting relation: %w", err)
	}
	return tag.RowsAffected() > 0, nil
}

// BulkInsertRelations inserts all relations in a loop. Must be called inside a transaction.
func (r *IssueRelationRepository) BulkInsertRelations(ctx context.Context, relations []model.IssueRelation) error {
	db := extctx.GetDb(ctx, r.pool)
	for _, rel := range relations {
		_, err := db.Exec(ctx, `
			INSERT INTO issues.issue_relation
				(id_project, id_issue_from, id_issue_to, relation_type, relation_sub_type, lag_minutes, created_by)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
		`,
			rel.IdProject, rel.IdIssueFrom, rel.IdIssueTo,
			rel.RelationType, rel.RelationSubType, rel.LagMinutes, rel.CreatedBy,
		)
		if err != nil {
			return fmt.Errorf("bulk inserting relation: %w", err)
		}
	}
	return nil
}

// HasCycle reports whether adding edge from→to for relationType would create a cycle.
// Only valid for "hierarchy" and "schedule". Call inside the same transaction as InsertRelation.
func (r *IssueRelationRepository) HasCycle(ctx context.Context, relationType string, from, to int64) (bool, error) {
	db := extctx.GetDb(ctx, r.pool)
	q := `
		WITH RECURSIVE reachable(id_reach, depth) AS (
			SELECT id_issue_to, 1
			FROM issues.issue_relation
			WHERE id_issue_from = $1 AND relation_type = $2

			UNION ALL

			SELECT r.id_issue_to, rc.depth + 1
			FROM issues.issue_relation r
			INNER JOIN reachable rc ON r.id_issue_from = rc.id_reach
			WHERE r.relation_type = $2
			  AND rc.depth < 100
		)
		SELECT 1 FROM reachable WHERE id_reach = $3 LIMIT 1
	`
	var flag int
	err := db.QueryRow(ctx, q, to, relationType, from).Scan(&flag)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("checking relation cycle: %w", err)
	}
	return true, nil
}
