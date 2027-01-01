package test

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"time"

	"github.com/bitmaster-sk/rurdesk/api/internal/extctx"
	"github.com/bitmaster-sk/rurdesk/api/internal/injector"
	"github.com/bitmaster-sk/rurdesk/api/internal/model"
	"github.com/bitmaster-sk/rurdesk/api/internal/repository"
)

type agentRunChangeRecorder struct {
	mu      sync.Mutex
	changes []repository.AgentRunChange
}

func (r *agentRunChangeRecorder) AgentRunsChanged(change repository.AgentRunChange) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.changes = append(r.changes, change)
}

func (r *agentRunChangeRecorder) drain() []repository.AgentRunChange {
	r.mu.Lock()
	defer r.mu.Unlock()
	changes := r.changes
	r.changes = nil
	return changes
}

// runWriters are the repositories that report run changes, all to one listener.
type runWriters struct {
	s             *AgentFleetSuite
	recorder      *agentRunChangeRecorder
	runs          *repository.AgentRunRepository
	tasks         *repository.AgentTaskRepository
	issues        *repository.IssueRepository
	states        *repository.StateRepository
	releases      *repository.ReleaseRepository
	conversations *repository.AgentConversationRepository
	reports       *repository.ReportRepository
	projects      *repository.ProjectRepository
	teams         *repository.TeamRepository
}

// runWriters report to a recorder.
func (s *AgentFleetSuite) runWriters() *runWriters {
	recorder := &agentRunChangeRecorder{}
	writers := s.runWritersTo(recorder)
	writers.recorder = recorder
	return writers
}

func (s *AgentFleetSuite) runWritersTo(listener repository.AgentRunChangeListener) *runWriters {
	pool := s.App.Pool
	return &runWriters{
		s:             s,
		runs:          repository.NewAgentRunRepository(pool, listener),
		tasks:         repository.NewAgentTaskRepository(pool, listener),
		issues:        repository.NewIssueRepository(pool, listener),
		states:        repository.NewStateRepository(pool, listener),
		releases:      repository.NewReleaseRepository(pool, listener),
		conversations: repository.NewAgentConversationRepository(pool, listener),
		reports:       repository.NewReportRepository(pool, listener),
		projects:      repository.NewProjectRepository(pool, listener),
		teams:         repository.NewTeamRepository(pool, listener),
	}
}

// reportsAs checks that the write tells about the change after the commit, and nothing after a rollback.
func (w *runWriters) reportsAs(name string, want func() repository.AgentRunChange, write func(ctx context.Context) error) {
	w.s.T().Helper()
	errAbort := errors.New("abort")
	inTx := func(ctx context.Context) error {
		err := write(ctx)
		w.s.Empty(w.recorder.changes, "%s: not committed yet", name)
		return err
	}
	w.s.Require().ErrorIs(extctx.RunInTx(context.Background(), w.s.App.Pool, func(ctx context.Context) error {
		w.s.Require().NoError(inTx(ctx), name)
		return errAbort
	}), errAbort, name)
	w.s.Empty(w.recorder.drain(), "%s: rolled back", name)

	w.s.Require().NoError(extctx.RunInTx(context.Background(), w.s.App.Pool, inTx), name)
	w.s.Equal([]repository.AgentRunChange{want()}, w.recorder.drain(), name)
}

func changedRun(idsRun ...int64) func() repository.AgentRunChange {
	return func() repository.AgentRunChange { return repository.AgentRunChange{IdsRun: idsRun} }
}

func (s *AgentFleetSuite) TestRunWritesReportTheRun() {
	w := s.runWriters()
	idAgent, idOther := s.newAgent("change run", s.IdProjectA), s.newAgent("change run other", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "change run")
	var idRun int64
	insertedRun := func() repository.AgentRunChange { return repository.AgentRunChange{IdsRun: []int64{idRun}} }

	w.reportsAs("insert", insertedRun, func(ctx context.Context) error {
		run, err := w.runs.InsertForIssue(ctx, iss.IdIssue, idAgent, iss.IdProject, emptyStagePlan(s.T()))
		if err == nil {
			idRun = run.IdRun
		}
		return err
	})
	w.reportsAs("transition", changedRun(idRun), func(ctx context.Context) error {
		_, err := w.runs.TransitionPhase(ctx, idRun, "queued", "in_progress", "system", nil, "")
		return err
	})
	w.reportsAs("reassign", changedRun(idRun), func(ctx context.Context) error {
		_, err := w.runs.ReassignAgent(ctx, idRun, idOther)
		return err
	})
	w.reportsAs("stage plan", changedRun(idRun), func(ctx context.Context) error {
		_, err := w.runs.UpdateStagePlan(ctx, idRun, json.RawMessage(`{"stages":[]}`))
		return err
	})
	s.transition(idRun, "in_progress", "failed")
	w.reportsAs("reconcile", changedRun(idRun), func(ctx context.Context) error {
		_, err := w.runs.ReconcileToPhase(ctx, idRun, "failed", "in_progress", "agent", "")
		return err
	})

	_, err := w.runs.TransitionPhase(context.Background(), idRun, "queued", "in_progress", "system", nil, "")
	s.ErrorIs(err, repository.ErrPhaseMismatch)
	s.transition(idRun, "in_progress", "done")
	run, err := w.runs.ReassignAgent(context.Background(), idRun, idAgent)
	s.Require().NoError(err)
	s.Nil(run)
	s.Empty(w.recorder.drain(), "nothing was written")

	w.reportsAs("insert chat", insertedRun, func(ctx context.Context) error {
		run, err := w.runs.InsertForConversation(ctx, idAgent, nil)
		if err == nil {
			idRun = run.IdRun
		}
		return err
	})
	idChat := s.newChat(idAgent, nil, "in_progress")
	w.reportsAs("chat project", changedRun(idChat), func(ctx context.Context) error {
		return w.runs.SetChatProject(ctx, idChat, s.IdProjectA)
	})
	s.Require().NoError(w.runs.SetChatProject(context.Background(), idChat, s.IdProjectA))
	s.Empty(w.recorder.drain(), "the chat already has a project")
}

func (s *AgentFleetSuite) TestTaskWritesReportTheRun() {
	w := s.runWriters()
	idAgent := s.newAgent("change task", s.IdProjectA)
	idRun := s.newIssueRunIn(idAgent, s.IdProjectA, "in_progress", "change task")
	var idTask int64

	w.reportsAs("insert", changedRun(idRun), func(ctx context.Context) error {
		task, err := w.tasks.Insert(ctx, idRun, idAgent, "design", 1)
		if err == nil {
			idTask = task.IdTask
		}
		return err
	})
	w.reportsAs("transition", changedRun(idRun), func(ctx context.Context) error {
		_, err := w.tasks.TransitionStatus(ctx, idTask, "pending", "active")
		return err
	})
	w.reportsAs("stats", changedRun(idRun), func(ctx context.Context) error {
		return w.tasks.UpdateStats(ctx, idTask, ptr(5), nil, nil, nil, nil, nil, nil, ptr(0.5), false)
	})
	w.reportsAs("complete", changedRun(idRun), func(ctx context.Context) error {
		_, err := w.tasks.CompleteReconcilable(ctx, idTask, "completed", nil)
		return err
	})
	_, err := w.tasks.TransitionStatus(context.Background(), idTask, "pending", "active")
	s.ErrorIs(err, repository.ErrTaskStatusMismatch)
	s.Empty(w.recorder.drain(), "nothing was written")

	s.exec("UPDATE agent.task SET status = 'active' WHERE id_task = $1", idTask)
	w.reportsAs("cancel", changedRun(idRun), func(ctx context.Context) error {
		_, err := w.tasks.CancelNonTerminalForRun(ctx, idRun)
		return err
	})
	_, err = w.tasks.CancelNonTerminalForRun(context.Background(), idRun)
	s.Require().NoError(err)
	s.Empty(w.recorder.drain(), "no task was left to cancel")

	s.exec("UPDATE agent.task SET status = 'active' WHERE id_task = $1", idTask)
	w.reportsAs("gateway restart", changedRun(idRun), func(ctx context.Context) error {
		_, err := w.tasks.FailActiveForAgent(ctx, idAgent)
		return err
	})
}

func (s *AgentFleetSuite) TestHeartbeatReportsOnlyARunThatWasSilent() {
	w := s.runWriters()
	idAgent := s.newAgent("change heartbeat", s.IdProjectA)
	idRun := s.newIssueRunIn(idAgent, s.IdProjectA, "in_progress", "change heartbeat")
	idTask := s.newTask(idRun, idAgent, "design", "active")
	record := func(ctx context.Context) error { return w.tasks.RecordHeartbeat(ctx, idTask) }

	s.exec("UPDATE agent.task SET started_at = now() - interval '6 minutes', last_heartbeat_at = NULL WHERE id_task = $1", idTask)
	w.reportsAs("silent since the start", changedRun(idRun), record)
	s.exec("UPDATE agent.task SET last_heartbeat_at = now() - interval '6 minutes' WHERE id_task = $1", idTask)
	w.reportsAs("silent", changedRun(idRun), record)

	s.Require().NoError(record(context.Background()))
	s.Empty(w.recorder.drain(), "an ordinary heartbeat")
	s.exec("UPDATE agent.task SET status = 'completed' WHERE id_task = $1", idTask)
	s.ErrorIs(record(context.Background()), repository.ErrTaskStatusMismatch)
}

func (s *AgentFleetSuite) TestHeartbeatSweepReportsAlsoSilentRuns() {
	w := s.runWriters()
	idAgent := s.newAgent("change sweep", s.IdProjectA)
	run := func(title, silence string) (idRun, idTask int64) {
		idRun = s.newIssueRunIn(idAgent, s.IdProjectA, "in_progress", title)
		idTask = s.newTask(idRun, idAgent, "design", "active")
		s.exec("UPDATE agent.task SET last_heartbeat_at = now() - $2::interval WHERE id_task = $1", idTask, silence)
		return idRun, idTask
	}
	s.exec("UPDATE agent.task SET status = 'completed' WHERE status = 'active'")
	wedged, idWedged := run("change wedged", "11 minutes")
	silent, idSilent := run("change silent", "6 minutes")
	run("change alive", "1 minute")

	failed, err := w.tasks.FailStaleHeartbeats(context.Background(), 10*time.Minute)

	s.Require().NoError(err)
	s.Equal([]repository.FailedTask{{IdRun: wedged, IdTask: idWedged}}, failed)
	changes := w.recorder.drain()
	s.Require().Len(changes, 1)
	s.ElementsMatch([]int64{wedged, silent}, changes[0].IdsRun)
	task, err := w.tasks.LoadById(context.Background(), idSilent)
	s.Require().NoError(err)
	s.Equal("active", task.Status)
}

func (s *AgentFleetSuite) TestIssueStateAndReleaseWritesReportWhatTheyChange() {
	w := s.runWriters()
	idAgent := s.newAgent("change issue", s.IdProjectA)
	iss := s.newIssue(s.IdProjectA, idAgent, "change issue")
	idRun := s.newIssueRun(idAgent, iss, "in_progress")
	s.newTask(idRun, idAgent, "design", "completed")
	changedIssue := func() repository.AgentRunChange { return repository.AgentRunChange{IdsIssue: []int64{iss.IdIssue}} }
	states, err := w.states.LoadStates(context.Background(), []int64{s.IdProjectA})
	s.Require().NoError(err)
	idState := states[0].IdState
	s.exec("UPDATE issues.issue SET id_state = $2 WHERE id_issue = $1", iss.IdIssue, idState)
	loaded, err := w.issues.LoadIssuesByIds(context.Background(), &model.LoadIssuesFilter{IdsIssue: []int64{iss.IdIssue}})
	s.Require().NoError(err)

	w.reportsAs("update", changedIssue, func(ctx context.Context) error {
		_, err := w.issues.UpdateIssue(ctx, loaded[0])
		return err
	})
	w.reportsAs("update state", changedIssue, func(ctx context.Context) error {
		return w.issues.UpdateIssueState(ctx, iss.IdIssue, idState)
	})
	w.reportsAs("bulk update", changedIssue, func(ctx context.Context) error {
		_, err := w.issues.BulkUpdateIssues(ctx, s.IdProjectA, []model.BulkEditIssueEntryReq{{IdIssuePublic: iss.IdIssuePublic}}, s.MemberA.IdUser)
		return err
	})
	w.reportsAs("state", func() repository.AgentRunChange { return repository.AgentRunChange{IdsState: []int64{idState}} }, func(ctx context.Context) error {
		state, err := w.states.LoadState(ctx, s.IdProjectA, idState)
		s.Require().NoError(err)
		_, err = w.states.UpdateState(ctx, state)
		return err
	})
	s.exec("UPDATE issues.issue SET id_state = NULL WHERE id_project = $1 AND id_issue <> $2", s.IdProjectA, iss.IdIssue)
	w.reportsAs("reassign state", changedIssue, func(ctx context.Context) error {
		return w.states.ReassignIssuesState(ctx, s.IdProjectA, idState, nil)
	})
	w.reportsAs("delete", func() repository.AgentRunChange {
		return repository.AgentRunChange{Deleted: []repository.DeletedAgentRun{
			{IdRun: idRun, RunSubject: model.RunSubject{Kind: "issue", IdProject: ptr(s.IdProjectA)}},
		}}
	}, func(ctx context.Context) error { return w.issues.DeleteIssue(ctx, s.IdProjectA, iss.IdIssuePublic) })
	_, err = w.runs.LoadById(context.Background(), idRun)
	s.ErrorIs(err, repository.ErrRunNotFound)

	idRelease := s.newRelease("change release")
	release, err := w.releases.LoadById(context.Background(), idRelease)
	s.Require().NoError(err)
	w.reportsAs("release", func() repository.AgentRunChange { return repository.AgentRunChange{IdsRelease: []int64{idRelease}} }, func(ctx context.Context) error {
		return w.releases.UpdateDraft(ctx, release)
	})
	idNotes := s.newReleaseRun(idAgent, idRelease, "queued")
	s.newTask(idNotes, idAgent, "release_notes", "completed")
	w.reportsAs("delete release runs", func() repository.AgentRunChange {
		return repository.AgentRunChange{Deleted: []repository.DeletedAgentRun{
			{IdRun: idNotes, RunSubject: model.RunSubject{Kind: "release_notes", IdProject: ptr(s.IdProjectA)}},
		}}
	}, func(ctx context.Context) error { return w.runs.DeleteByRelease(ctx, idRelease) })
}

func (s *AgentFleetSuite) TestConversationAndReportWritesReportTheOwners() {
	w := s.runWriters()
	deletedRun := func(idRun, idOwner int64, kind string) repository.DeletedAgentRun {
		return repository.DeletedAgentRun{IdRun: idRun, RunSubject: model.RunSubject{Kind: kind, IdProject: ptr(s.IdProjectA), IdOwner: &idOwner}}
	}
	idConversationOf := func(idRun int64) int64 {
		conversation, err := w.conversations.LoadConversationByRun(context.Background(), idRun)
		s.Require().NoError(err)
		return conversation.IdConversation
	}
	idAuthor := idOfNewUser(s, "fleet-change-author@test.sk")

	idChat := s.newChat(s.newAgent("change chat", s.IdProjectA), ptr(s.IdProjectA), "awaiting_input")
	idConversation := idConversationOf(idChat)
	w.reportsAs("delete conversation", func() repository.AgentRunChange {
		return repository.AgentRunChange{Deleted: []repository.DeletedAgentRun{deletedRun(idChat, s.MemberA.IdUser, "chat")}}
	}, func(ctx context.Context) error { return w.conversations.DeleteConversation(ctx, idConversation) })

	idAgent := s.newAgent("change report", s.IdProjectA)
	unanswered, idReport := s.newReportRun(idAgent, s.IdProjectA, idAuthor, true, "queued")
	changedReport := func() repository.AgentRunChange { return repository.AgentRunChange{IdsReport: []int64{idReport}} }
	w.reportsAs("rename report", changedReport, func(ctx context.Context) error {
		_, err := w.reports.UpdateReport(ctx, idReport, idAuthor, &model.EditReportReq{Name: ptr("renamed")})
		return err
	})
	w.reportsAs("share report", changedReport, func(ctx context.Context) error {
		_, err := w.reports.UpdateReport(ctx, idReport, idAuthor, &model.EditReportReq{IsShared: ptr(false)})
		return err
	})
	for _, req := range []*model.EditReportReq{
		{Description: ptr("other")},
		{Name: ptr("lost"), UpdateAt: ptr(time.Unix(0, 0).UTC())},
	} {
		_, err := w.reports.UpdateReport(context.Background(), idReport, idAuthor, req)
		s.Require().NoError(err)
	}
	s.Empty(w.recorder.drain(), "neither the name nor the sharing was written")
	w.reportsAs("delete report", func() repository.AgentRunChange {
		return repository.AgentRunChange{Deleted: []repository.DeletedAgentRun{deletedRun(unanswered, s.MemberA.IdUser, "report")}}
	}, func(ctx context.Context) error {
		_, err := w.conversations.DeleteConversationsOfReport(ctx, idReport)
		return err
	})

	idAgent = s.newAgent("change author", s.IdProjectA)
	ofAuthorReport, _ := s.newReportRun(idAgent, s.IdProjectA, idAuthor, true, "queued")
	w.reportsAs("delete author", func() repository.AgentRunChange {
		return repository.AgentRunChange{Deleted: []repository.DeletedAgentRun{deletedRun(ofAuthorReport, s.MemberA.IdUser, "report")}}
	}, func(ctx context.Context) error {
		runs, err := w.conversations.DeleteChatRunsOfOwner(ctx, idAuthor)
		s.Empty(runs, "it had no answer")
		return err
	})
}

func idOfNewUser(s *AgentFleetSuite, email string) int64 {
	s.T().Helper()
	createUserAsAdmin(s.T(), s.App, s.AdminToken, `{"name":"`+email+`","email":"`+email+`","password":"kreslo"}`)
	user, err := injector.GetUserRepository().LoadUserByEmail(context.Background(), email)
	s.Require().NoError(err)
	return user.IdUser
}

func (s *AgentFleetSuite) newTeam(name string, idsUser, idsProject []int64) int64 {
	s.T().Helper()
	var idTeam int64
	s.Require().NoError(s.App.Pool.QueryRow(context.Background(),
		"INSERT INTO users.team (name) VALUES ($1) RETURNING id_team", name).Scan(&idTeam))
	s.exec("INSERT INTO users.user_team (id_user, id_team) SELECT unnest($1::bigint[]), $2", idsUser, idTeam)
	s.exec("INSERT INTO projects.project_team (id_project, id_team) SELECT unnest($1::bigint[]), $2", idsProject, idTeam)
	return idTeam
}

func (s *AgentFleetSuite) TestWritesThatTakeAProjectAwayReportItsRuns() {
	w := s.runWriters()
	idProject := createProject(s.T(), s.App, s.AdminToken, "fleet-change-lost")
	defer s.exec("DELETE FROM projects.project WHERE id_project = $1", idProject)
	idEmpty := createProject(s.T(), s.App, s.AdminToken, "fleet-change-lost-empty")
	defer s.exec("DELETE FROM projects.project WHERE id_project = $1", idEmpty)
	idAgent := s.newAgent("change lost", idProject)
	idQueued := s.newIssueRunIn(idAgent, idProject, "queued", "change lost queued")
	idDone := s.newIssueRunIn(idAgent, idProject, "done", "change lost done")
	s.addMember(idProject, s.MemberA.IdUser)
	idChat := s.newChat(idAgent, &idProject, "in_progress")
	idMember, idByTeam := s.MemberA.IdUser, idOfNewUser(s, "fleet-change-by-team@test.sk")
	idTeam := s.newTeam("change lost", []int64{idMember, idByTeam}, []int64{idProject, idEmpty})
	defer s.exec("DELETE FROM users.team WHERE id_team = $1", idTeam)
	lost := func(idsUser ...int64) func() repository.AgentRunChange {
		return func() repository.AgentRunChange {
			return repository.AgentRunChange{Lost: []repository.LostAgentRuns{{IdProject: idProject, IdsUser: idsUser, IdsRun: []int64{idQueued, idDone}}}}
		}
	}

	w.reportsAs("project member", lost(idMember), func(ctx context.Context) error {
		return w.projects.DeleteProjectUser(ctx, idProject, idMember)
	})
	w.reportsAs("team member", lost(idMember), func(ctx context.Context) error {
		return w.teams.DeleteUserFromTeam(ctx, idMember, idTeam)
	})
	w.reportsAs("project team", lost(idByTeam), func(ctx context.Context) error {
		return w.projects.DeleteProjectTeam(ctx, idProject, idTeam)
	})
	s.exec("INSERT INTO projects.project_team (id_project, id_team) VALUES ($1, $2)", idProject, idTeam)
	w.reportsAs("team", lost(idByTeam), func(ctx context.Context) error { return w.teams.DeleteTeam(ctx, idTeam) })
	s.Require().NoError(w.projects.DeleteProjectUser(context.Background(), idProject, idMember))
	s.Require().NoError(w.projects.DeleteProject(context.Background(), idEmpty))
	s.Empty(w.recorder.drain(), "no member or no run was lost")

	idTeam = s.newTeam("change lost again", []int64{idByTeam}, []int64{idProject})
	s.exec("DELETE FROM projects.project_user WHERE id_project = $1", idProject)
	var idsAdminAndTeam []int64
	s.Require().NoError(s.App.Pool.QueryRow(context.Background(),
		"SELECT array_agg(id_user ORDER BY id_user) FROM users.user WHERE is_admin OR id_user = $1", idByTeam).Scan(&idsAdminAndTeam))
	s.Require().NoError(w.projects.DeleteProject(context.Background(), idProject))
	changes := w.recorder.drain()
	s.Require().Len(changes, 1)
	s.ElementsMatch([]repository.LostAgentRuns{
		{IdProject: idProject, IdsUser: idsAdminAndTeam, IdsRun: []int64{idQueued, idDone}},
		{IdProject: idProject, IdsUser: []int64{idMember}, IdsRun: []int64{idChat}},
	}, changes[0].Lost, "an admin needs no membership, a private run has only its owner")
}
