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

type ProjectRepository struct {
	agentRunChangeReporter
	pool *pgxpool.Pool
}

func NewProjectRepository(pool *pgxpool.Pool, agentRunChanges AgentRunChangeListener) *ProjectRepository {
	return &ProjectRepository{pool: pool, agentRunChangeReporter: agentRunChangeReporter{listener: agentRunChanges}}
}

func (r *ProjectRepository) InsertProject(ctx context.Context, p *model.Project) (*model.Project, error) {
	db := extctx.GetDb(ctx, r.pool)
	err := db.QueryRow(ctx,
		`INSERT INTO projects.project(name, color) VALUES ($1, $2) RETURNING id_project`,
		p.Name, p.Color,
	).Scan(&p.IdProject)
	if err != nil {
		return nil, fmt.Errorf("inserting project: %w", err)
	}
	return p, nil
}

func (r *ProjectRepository) UpdateProject(ctx context.Context, p *model.Project) error {
	db := extctx.GetDb(ctx, r.pool)
	_, err := db.Exec(ctx, `
		UPDATE projects.project
		SET name = $1, color = $2, id_state_default = $3, id_severity_default = $4, id_issue_type_default = $5
		WHERE id_project = $6
	`, p.Name, p.Color, p.IdStateDefault, p.IdSeverityDefault, p.IdIssueTypeDefault, p.IdProject)
	if err != nil {
		return fmt.Errorf("updating project: %w", err)
	}
	return nil
}

func (r *ProjectRepository) DeleteProject(ctx context.Context, idProject int64) error {
	err := r.execLosingAgentRuns(ctx, r.pool, `
		WITH deleted AS (
			DELETE FROM projects.project WHERE id_project = $2 RETURNING id_project
		), lost AS (
			SELECT pru.id_project, pru.id_user
			FROM deleted JOIN projects.project_user pru ON pru.id_project = deleted.id_project
			UNION
			SELECT prt.id_project, ust.id_user
			FROM deleted
			JOIN projects.project_team prt ON prt.id_project = deleted.id_project
			JOIN users.user_team ust ON ust.id_team = prt.id_team
			UNION
			SELECT deleted.id_project, usr.id_user
			FROM deleted CROSS JOIN users.user usr
			WHERE usr.is_admin
		)`+lostAgentRunsSelect+`
		UNION ALL
		SELECT r.id_project, ARRAY[conv.id_user], array_agg(r.id_run ORDER BY r.id_run)
		FROM deleted
		JOIN agent.run r ON r.id_project = deleted.id_project AND r.kind = ANY($1::text[])
		JOIN agent.conversation conv ON conv.id_run = r.id_run
		GROUP BY r.id_project, conv.id_user
	`, idProject)
	if err != nil {
		return fmt.Errorf("deleting project: %w", err)
	}
	return nil
}

func (r *ProjectRepository) LoadProjects(ctx context.Context, idsProject []int64) ([]*model.Project, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, `
		SELECT prj.id_project, prj.name, prj.color, prj.id_state_default, prj.id_severity_default, prj.id_issue_type_default
		FROM projects.project prj
		WHERE prj.id_project = ANY($1)
		ORDER BY prj.name
	`, idsProject)
	if err != nil {
		return nil, fmt.Errorf("querying projects: %w", err)
	}
	projects, err := pgx.CollectRows(rows, pgx.RowToAddrOfStructByName[model.Project])
	if err != nil {
		return nil, fmt.Errorf("collecting projects: %w", err)
	}
	return projects, nil
}

func (r *ProjectRepository) LoadVisibleProjectIdsByUsers(ctx context.Context, idsUser []int64) (map[int64][]int64, error) {
	rows, err := extctx.GetDb(ctx, r.pool).Query(ctx, `
		SELECT pru.id_user, pru.id_project
		FROM projects.project_user pru
		WHERE pru.id_user = ANY($1)
		UNION
		SELECT ust.id_user, prt.id_project
		FROM projects.project_team prt
		INNER JOIN users.user_team ust ON ust.id_team = prt.id_team
		WHERE ust.id_user = ANY($1)
		UNION
		SELECT usr.id_user, prj.id_project
		FROM users.user usr
		CROSS JOIN projects.project prj
		WHERE usr.id_user = ANY($1) AND usr.is_admin
	`, idsUser)
	if err != nil {
		return nil, fmt.Errorf("querying visible projects: %w", err)
	}
	idsProject := map[int64][]int64{}
	var idUser, idProject int64
	_, err = pgx.ForEachRow(rows, []any{&idUser, &idProject}, func() error {
		idsProject[idUser] = append(idsProject[idUser], idProject)
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("reading visible projects: %w", err)
	}
	return idsProject, nil
}

func (r *ProjectRepository) CountProjects(ctx context.Context) (int, error) {
	var total int
	if err := extctx.GetDb(ctx, r.pool).QueryRow(ctx, "SELECT count(*) FROM projects.project").Scan(&total); err != nil {
		return 0, fmt.Errorf("counting projects: %w", err)
	}
	return total, nil
}

func (r *ProjectRepository) LoadProjectsMembers(ctx context.Context, idsProject []int64) ([]*model.User, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, `
		SELECT DISTINCT u.id_user, u.name, u.email, u.color_avatar_bg, u.avatar_initials, u.is_agent, u.is_active
		FROM (
			SELECT usr.id_user, usr.name, usr.email, usr.color_avatar_bg, usr.avatar_initials, usr.is_agent, usr.is_active
			FROM
				projects.project prj
				INNER JOIN projects.project_user pru ON prj.id_project = pru.id_project
				INNER JOIN users.user usr ON usr.id_user = pru.id_user
			WHERE
				prj.id_project = ANY($1)
			UNION
			SELECT usr.id_user, usr.name, usr.email, usr.color_avatar_bg, usr.avatar_initials, usr.is_agent, usr.is_active
			FROM
				projects.project prj
				INNER JOIN projects.project_team prt ON prj.id_project = prt.id_project
				INNER JOIN users.user_team ust ON ust.id_team = prt.id_team
				INNER JOIN users.user usr ON ust.id_user = usr.id_user
			WHERE
				prj.id_project = ANY($1)
		) u
	`, idsProject)
	if err != nil {
		return nil, fmt.Errorf("querying project members: %w", err)
	}
	// Lax variant because password is not selected
	members, err := pgx.CollectRows(rows, pgx.RowToAddrOfStructByNameLax[model.User])
	if err != nil {
		return nil, fmt.Errorf("collecting project members: %w", err)
	}
	return members, nil
}

func (r *ProjectRepository) LoadProject(ctx context.Context, idProject int64) (*model.Project, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, `
		SELECT prj.id_project, prj.name, prj.color, prj.id_state_default, prj.id_severity_default, prj.id_issue_type_default
		FROM projects.project prj
		WHERE prj.id_project = $1
	`, idProject)
	if err != nil {
		return nil, fmt.Errorf("querying project: %w", err)
	}
	project, err := pgx.CollectOneRow(rows, pgx.RowToAddrOfStructByName[model.Project])
	if err != nil {
		return nil, fmt.Errorf("collecting project: %w", err)
	}
	return project, nil
}

// LoadProjectIdsWhereUserOwner returns the ids of every project where idUser holds
// owner-level access, directly or via an owner-ranked team. Used by the admin
// disable/delete path: a user who is a project's last active owner cannot be
// disabled or deleted without orphaning the project.
func (r *ProjectRepository) LoadProjectIdsWhereUserOwner(ctx context.Context, idUser int64) ([]int64, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, `
		SELECT id_project FROM projects.project_user
		WHERE id_user = $1 AND role = 'owner'
		UNION
		SELECT pt.id_project FROM projects.project_team pt
		INNER JOIN users.user_team ut ON ut.id_team = pt.id_team
		WHERE ut.id_user = $1 AND pt.role = 'owner'
	`, idUser)
	if err != nil {
		return nil, fmt.Errorf("querying owner projects of user %d: %w", idUser, err)
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, fmt.Errorf("scanning owner project id: %w", err)
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterating owner project ids: %w", err)
	}
	return ids, nil
}

// LoadProjectName returns just the project name, for guard error messages.
func (r *ProjectRepository) LoadProjectName(ctx context.Context, idProject int64) (string, error) {
	db := extctx.GetDb(ctx, r.pool)
	var name string
	err := db.QueryRow(ctx, `SELECT name FROM projects.project WHERE id_project = $1`, idProject).Scan(&name)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", fmt.Errorf("project %d not found", idProject)
	}
	if err != nil {
		return "", fmt.Errorf("loading project %d name: %w", idProject, err)
	}
	return name, nil
}

func (r *ProjectRepository) LoadProjectByIssue(ctx context.Context, idIssue int64) (*model.Project, error) {
	db := extctx.GetDb(ctx, r.pool)
	rows, err := db.Query(ctx, `
		SELECT prj.id_project, prj.name, prj.color, prj.id_state_default, prj.id_severity_default, prj.id_issue_type_default
		FROM projects.project prj
		INNER JOIN issues.issue iss ON iss.id_project = prj.id_project
		WHERE iss.id_issue = $1
	`, idIssue)
	if err != nil {
		return nil, fmt.Errorf("querying project by issue: %w", err)
	}
	project, err := pgx.CollectOneRow(rows, pgx.RowToAddrOfStructByName[model.Project])
	if err != nil {
		return nil, fmt.Errorf("collecting project by issue: %w", err)
	}
	return project, nil
}

func (r *ProjectRepository) InsertProjectUser(ctx context.Context, idProject, idUser int64, role model.Role) error {
	db := extctx.GetDb(ctx, r.pool)
	_, err := db.Exec(ctx,
		`INSERT INTO projects.project_user(id_project, id_user, role) VALUES ($1, $2, $3)`,
		idProject, idUser, role)
	if err != nil {
		return fmt.Errorf("inserting project user: %w", err)
	}
	return nil
}

func (r *ProjectRepository) InsertProjectTeam(ctx context.Context, idProject, idTeam int64, role model.Role) error {
	db := extctx.GetDb(ctx, r.pool)
	_, err := db.Exec(ctx,
		`INSERT INTO projects.project_team(id_project, id_team, role) VALUES ($1, $2, $3)`,
		idProject, idTeam, role)
	if err != nil {
		return fmt.Errorf("inserting project team: %w", err)
	}
	return nil
}

func (r *ProjectRepository) UpdateProjectUserRole(ctx context.Context, idProject, idUser int64, role model.Role) error {
	db := extctx.GetDb(ctx, r.pool)
	_, err := db.Exec(ctx,
		`UPDATE projects.project_user SET role = $3 WHERE id_project = $1 AND id_user = $2`,
		idProject, idUser, role)
	if err != nil {
		return fmt.Errorf("updating project user role: %w", err)
	}
	return nil
}

func (r *ProjectRepository) UpdateProjectTeamRole(ctx context.Context, idProject, idTeam int64, role model.Role) error {
	db := extctx.GetDb(ctx, r.pool)
	_, err := db.Exec(ctx,
		`UPDATE projects.project_team SET role = $3 WHERE id_project = $1 AND id_team = $2`,
		idProject, idTeam, role)
	if err != nil {
		return fmt.Errorf("updating project team role: %w", err)
	}
	return nil
}

func (r *ProjectRepository) DeleteProjectUser(ctx context.Context, idProject, idUser int64) error {
	err := r.execLosingAgentRuns(ctx, r.pool, `
		WITH lost AS (
			DELETE FROM projects.project_user WHERE id_project = $2 AND id_user = $3 RETURNING id_project, id_user
		)`+lostAgentRunsSelect, idProject, idUser)
	if err != nil {
		return fmt.Errorf("deleting project user: %w", err)
	}
	return nil
}

func (r *ProjectRepository) DeleteProjectTeam(ctx context.Context, idProject, idTeam int64) error {
	err := r.execLosingAgentRuns(ctx, r.pool, `
		WITH deleted AS (
			DELETE FROM projects.project_team WHERE id_project = $2 AND id_team = $3 RETURNING id_project, id_team
		), lost AS (
			SELECT deleted.id_project, ust.id_user
			FROM deleted JOIN users.user_team ust ON ust.id_team = deleted.id_team
		)`+lostAgentRunsSelect, idProject, idTeam)
	if err != nil {
		return fmt.Errorf("deleting project team: %w", err)
	}
	return nil
}
