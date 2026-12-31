package common

import (
	"strings"
	"testing"
)

func TestRenderPrompt_EachStageProducesNonEmptyOutput(t *testing.T) {
	stages := []string{
		StageBrainstorming,
		StageDesign,
		StageImplementationPlan,
		StageImplementation,
	}
	for _, stage := range stages {
		t.Run(stage, func(t *testing.T) {
			task := Task{
				IdTask:        100,
				IdRun:         42,
				IdIssue:       7,
				IdProject:     1,
				IdIssuePublic: 11,
				Branch:        "agent/b84/i7/abc",
				IssueTitle:    "Test",
				IssueDesc:     "Desc",
				Stage:         stage,
				AttemptNo:     1,
			}
			out, err := RenderPrompt(task)
			if err != nil {
				t.Fatalf("RenderPrompt(%q) error: %v", stage, err)
			}
			if out == "" {
				t.Fatalf("RenderPrompt(%q) returned empty string", stage)
			}
			if !strings.Contains(out, "complete_stage") {
				t.Errorf("prompt for %q does not mention complete_stage — model won't know how to finish", stage)
			}
			if !strings.Contains(out, "id_task=100") && !strings.Contains(out, "100") {
				t.Errorf("prompt for %q does not contain id_task value", stage)
			}
		})
	}
}

// The complete_stage mandate must appear both at the top (primacy) and the end
// (recency) — this guards against a weaker model skipping the tool call and
// just writing its answer. The top rule must also say a plain message is
// discarded, not submitted.
func TestRenderPrompt_MandatesCompleteStageAtTopAndBottom(t *testing.T) {
	stages := []string{StageBrainstorming, StageDesign, StageImplementationPlan, StageImplementation, StageChat, StageReport}
	for _, stage := range stages {
		t.Run(stage, func(t *testing.T) {
			out, err := RenderPrompt(Task{IdTask: 100, IdRun: 42, IdIssue: 7, Stage: stage, AttemptNo: 1, Chat: &ChatContext{Mode: ChatModeReply}, Report: &ReportContext{}})
			if err != nil {
				t.Fatalf("RenderPrompt(%q) error: %v", stage, err)
			}
			firstIdx := strings.Index(out, "complete_stage")
			lastIdx := strings.LastIndex(out, "complete_stage")
			if firstIdx == -1 || firstIdx == lastIdx {
				t.Fatalf("prompt for %q must mention complete_stage at least twice (top + bottom)", stage)
			}
			// The top mention must precede "## Instructions", proving it sits in
			// the header rule, not only in the body.
			instrIdx := strings.Index(out, "## Instructions")
			if instrIdx == -1 || firstIdx > instrIdx {
				t.Errorf("prompt for %q: complete_stage mandate is not in the top header rule", stage)
			}
			if !strings.Contains(out, "DISCARDED") {
				t.Errorf("prompt for %q: top rule must warn that a plain message is discarded, not submitted", stage)
			}
		})
	}
}

func TestRenderPrompt_ImplementationPlanRequiresDiffBlocks(t *testing.T) {
	task := Task{
		IdTask:    100,
		IdRun:     42,
		IdIssue:   7,
		IdProject: 1,
		Stage:     StageImplementationPlan,
		AttemptNo: 1,
	}
	out, err := RenderPrompt(task)
	if err != nil {
		t.Fatalf("RenderPrompt error: %v", err)
	}
	// The agent must be told to emit ```diff fenced blocks — <app-diff-viewer>
	// renders those; other formats fall back to plain markdown.
	if !strings.Contains(out, "```diff") {
		t.Errorf("implementation_plan prompt does not instruct ```diff blocks; got:\n%s", out)
	}
	// Must be mandatory, not a soft parenthetical, or weaker models skip it.
	if !strings.Contains(out, "MUST") && !strings.Contains(out, "REQUIRED") {
		t.Errorf("implementation_plan prompt does not make diff blocks mandatory; got:\n%s", out)
	}
	// New files need the /dev/null vs b/<path> pattern too, or the agent falls
	// back to a plain ```go block that renders via markdown instead.
	if !strings.Contains(out, "/dev/null") {
		t.Errorf("implementation_plan prompt does not instruct new-file diffs against /dev/null; got:\n%s", out)
	}
	// Needs the `new file mode` header line, or diff2html infers a rename from
	// oldName(/dev/null) != newName and tags the file RENAMED instead of NEW.
	if !strings.Contains(out, "new file mode") {
		t.Errorf("implementation_plan prompt omits `new file mode` header; new files render as RENAMED. got:\n%s", out)
	}
}

func TestRenderPrompt_DesignStageOffersMockupOnRequest(t *testing.T) {
	// Only the design stage should teach the ```mockup convention — a mockup
	// only makes sense in the design output.
	withMockup := map[string]bool{
		StageBrainstorming:      false,
		StageDesign:             true,
		StageImplementationPlan: false,
		StageImplementation:     false,
	}
	for stage, want := range withMockup {
		t.Run(stage, func(t *testing.T) {
			task := Task{IdTask: 1, IdRun: 1, Stage: stage, AttemptNo: 1, Branch: "b"}
			out, err := RenderPrompt(task)
			if err != nil {
				t.Fatalf("RenderPrompt(%q) error: %v", stage, err)
			}
			got := strings.Contains(out, "```mockup")
			if got != want {
				t.Errorf("stage %q: contains ```mockup = %v, want %v; got:\n%s", stage, got, want, out)
			}
		})
	}
}

func TestRenderPrompt_DesignStagePlacesMockupLast(t *testing.T) {
	// The tracker renders the approval button right below the last mockup, so
	// the prompt must require the mockup to end the message.
	task := Task{IdTask: 1, IdRun: 1, Stage: StageDesign, AttemptNo: 1, Branch: "b"}
	out, err := RenderPrompt(task)
	if err != nil {
		t.Fatalf("RenderPrompt(%q) error: %v", StageDesign, err)
	}
	if !strings.Contains(out, "MUST be the LAST thing in the design message") {
		t.Errorf("design prompt does not require mockups to come last; got:\n%s", out)
	}
}

func TestRenderPrompt_NoHardTurnLimitProse(t *testing.T) {
	// The "## Budget … hard limit of N turns" prose was removed since even
	// large models ignore it; the real cap is the adapter's --max-turns flag.
	stages := []string{StageBrainstorming, StageDesign, StageImplementationPlan, StageImplementation}
	for _, stage := range stages {
		t.Run(stage, func(t *testing.T) {
			task := Task{IdTask: 1, IdRun: 1, Stage: stage, AttemptNo: 1, Branch: "b", MaxTurns: 50}
			out, err := RenderPrompt(task)
			if err != nil {
				t.Fatalf("RenderPrompt(%q) error: %v", stage, err)
			}
			if strings.Contains(out, "hard limit") || strings.Contains(out, "## Budget") {
				t.Errorf("stage %q prompt still carries the removed budget/hard-limit prose:\n%s", stage, out)
			}
		})
	}
}

func TestRenderPrompt_VocabSubstitution(t *testing.T) {
	// Each adapter's ToolVocab replaces the ALLOWED/FORBIDDEN tool tokens, and
	// must render only names its own harness has: a token from the wrong harness
	// makes the FORBIDDEN list forbid nothing.
	stages := []string{StageBrainstorming, StageDesign, StageImplementationPlan}
	for _, stage := range stages {
		t.Run(stage+"/goose", func(t *testing.T) {
			task := Task{IdTask: 1, IdRun: 1, Stage: stage, AttemptNo: 1, Branch: "b", Vocab: ToolVocabGoose}
			out, err := RenderPrompt(task)
			if err != nil {
				t.Fatalf("RenderPrompt error: %v", err)
			}
			for _, want := range []string{"`shell`", "`tree`", "`write`", "`edit`", "tracker__*"} {
				if !strings.Contains(out, want) {
					t.Errorf("goose %q prompt missing %q:\n%s", stage, want, out)
				}
			}
			for _, bad := range []string{"text_editor", "`Bash`", "`Write`", "mcp__tracker__*", "run_shell_command", "mcp_tracker_*"} {
				if strings.Contains(out, bad) {
					t.Errorf("goose %q prompt leaks non-goose token %q:\n%s", stage, bad, out)
				}
			}
		})
		t.Run(stage+"/claude", func(t *testing.T) {
			task := Task{IdTask: 1, IdRun: 1, Stage: stage, AttemptNo: 1, Branch: "b", Vocab: ToolVocabClaudeCode}
			out, err := RenderPrompt(task)
			if err != nil {
				t.Fatalf("RenderPrompt error: %v", err)
			}
			for _, want := range []string{"`Read`", "mcp__tracker__*"} {
				if !strings.Contains(out, want) {
					t.Errorf("claude %q prompt missing %q:\n%s", stage, want, out)
				}
			}
			_, afterAllowed, _ := strings.Cut(out, "ALLOWED")
			allowed, afterAllowed, _ := strings.Cut(afterAllowed, "\n")
			if !strings.Contains(allowed, "`Bash` (read-only `rg`/`grep`)") || !strings.Contains(allowed, "`Bash` (`rg --files`)") {
				t.Errorf("claude %q prompt offers no read-only search: %q", stage, allowed)
			}
			_, forbidden, _ := strings.Cut(afterAllowed, "FORBIDDEN")
			forbidden, _, _ = strings.Cut(forbidden, "\n")
			if !strings.Contains(forbidden, "`Bash` (mutating commands") {
				t.Errorf("claude %q prompt does not forbid mutating commands only: %q", stage, forbidden)
			}
			for _, bad := range []string{"`Grep`", "`Glob`", "read_file", "list_directory", "run_shell_command", "write_file", "mcp_tracker_*"} {
				if strings.Contains(out, bad) {
					t.Errorf("claude %q prompt names a tool Claude Code does not have (%q):\n%s", stage, bad, out)
				}
			}
		})
	}
}

func TestRenderPrompt_DefaultsToClaudeVocab(t *testing.T) {
	// A Task with no Vocab set must fall back to the Claude Code dictionary.
	task := Task{IdTask: 1, IdRun: 1, Stage: StageBrainstorming, AttemptNo: 1, Branch: "b"}
	out, err := RenderPrompt(task)
	if err != nil {
		t.Fatalf("RenderPrompt error: %v", err)
	}
	if !strings.Contains(out, "`Bash`") {
		t.Errorf("unset Vocab did not default to ToolVocabClaudeCode:\n%s", out)
	}
}

func TestRenderPrompt_RejectsUnknownStage(t *testing.T) {
	task := Task{IdTask: 1, Stage: "nonsense"}
	if _, err := RenderPrompt(task); err == nil {
		t.Errorf("expected error for unknown stage")
	}
}

func TestRenderPrompt_AttemptContext(t *testing.T) {
	const (
		revision   = "revision after user feedback"
		continuing = "continuing after the previous attempt stopped"
		gitStatus  = "git status"
		recreated  = "re-created from branch"
		lost       = "Its work is not available"
	)
	const branch = "agent/a1/i2/3"
	cases := []struct {
		name    string
		task    Task
		want    []string
		notWant []string
	}{
		{"first attempt", Task{AttemptNo: 1}, nil, []string{revision, continuing}},
		{"revision only", Task{AttemptNo: 2, IsRevision: true}, []string{revision}, []string{continuing}},
		{"continuation in the kept worktree",
			Task{AttemptNo: 2, ResumedAfter: "provider_rate_limited", ResumedWorktree: true, Branch: branch},
			[]string{continuing, "provider_rate_limited", gitStatus, branch}, []string{revision, recreated, lost}},
		{"continuation on a worktree re-created from the PR branch",
			Task{AttemptNo: 2, ResumedAfter: "unknown", Branch: branch, PrBranch: branch},
			[]string{continuing, recreated}, []string{lost}},
		{"continuation without the worktree",
			Task{AttemptNo: 2, ResumedAfter: "cancelled", Branch: branch},
			[]string{continuing, lost}, []string{gitStatus, recreated}},
		{"revision interrupted by a failure",
			Task{AttemptNo: 3, IsRevision: true, ResumedAfter: "provider_rate_limited", ResumedWorktree: true, Branch: branch},
			[]string{revision, continuing}, nil},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			testCase.task.IdTask, testCase.task.IdRun, testCase.task.Stage = 1, 1, StageImplementation
			testCase.task.Repo.BaseBranch = "main"
			out, err := RenderPrompt(testCase.task)
			if err != nil {
				t.Fatalf("RenderPrompt: %v", err)
			}
			for _, want := range testCase.want {
				if !strings.Contains(out, want) {
					t.Errorf("prompt lacks %q", want)
				}
			}
			for _, notWant := range testCase.notWant {
				if strings.Contains(out, notWant) {
					t.Errorf("prompt contains %q", notWant)
				}
			}
		})
	}
}

func TestRenderPrompt_InjectsApprovedArtifacts(t *testing.T) {
	const designMD = "DESIGN-MARKDOWN-BODY"
	const planMD = "PLAN-MARKDOWN-BODY"

	t.Run("implementation renders both above the instructions", func(t *testing.T) {
		task := Task{
			IdTask: 1, IdRun: 1, Stage: StageImplementation, AttemptNo: 1, Branch: "b",
			ApprovedDesign: designMD, ApprovedImplPlan: planMD,
		}
		out, err := RenderPrompt(task)
		if err != nil {
			t.Fatalf("RenderPrompt error: %v", err)
		}
		if !strings.Contains(out, designMD) {
			t.Errorf("prompt missing injected design body:\n%s", out)
		}
		if !strings.Contains(out, planMD) {
			t.Errorf("prompt missing injected plan body:\n%s", out)
		}
		// Artifacts must sit above the stage instructions so "the plan above" holds.
		if di, ii := strings.Index(out, planMD), strings.Index(out, "## Instructions"); di < 0 || ii < 0 || di > ii {
			t.Errorf("plan not rendered above ## Instructions (planIdx=%d instrIdx=%d)", di, ii)
		}
	})

	t.Run("empty artifacts render no headings", func(t *testing.T) {
		task := Task{IdTask: 1, IdRun: 1, Stage: StageDesign, AttemptNo: 1, Branch: "b"}
		out, err := RenderPrompt(task)
		if err != nil {
			t.Fatalf("RenderPrompt error: %v", err)
		}
		if strings.Contains(out, "Approved design") || strings.Contains(out, "Approved implementation plan") {
			t.Errorf("empty artifacts should render no headings:\n%s", out)
		}
	})

	t.Run("only design present", func(t *testing.T) {
		task := Task{
			IdTask: 1, IdRun: 1, Stage: StageImplementationPlan, AttemptNo: 1, Branch: "b",
			ApprovedDesign: designMD,
		}
		out, err := RenderPrompt(task)
		if err != nil {
			t.Fatalf("RenderPrompt error: %v", err)
		}
		if !strings.Contains(out, "Approved design") {
			t.Errorf("expected design heading; got:\n%s", out)
		}
		if strings.Contains(out, "Approved implementation plan") {
			t.Errorf("plan heading should be absent when ApprovedImplPlan is empty:\n%s", out)
		}
	})
}

func TestRenderPrompt_InjectsRejectedOutput(t *testing.T) {
	const rejectedMD = "REJECTED-DESIGN-BODY"

	t.Run("design revision renders the rejected output with a rejection warning", func(t *testing.T) {
		task := Task{
			IdTask: 1, IdRun: 1, Stage: StageDesign, AttemptNo: 2, Branch: "b",
			RejectedOutput: rejectedMD,
		}
		out, err := RenderPrompt(task)
		if err != nil {
			t.Fatalf("RenderPrompt error: %v", err)
		}
		if !strings.Contains(out, rejectedMD) {
			t.Errorf("prompt missing rejected output body:\n%s", out)
		}
		if !strings.Contains(out, "REJECTED") {
			t.Errorf("rejected output must be labeled as rejected:\n%s", out)
		}
		if strings.Contains(out, "already accepted") {
			t.Errorf("rejected output must NOT carry the approved label:\n%s", out)
		}
		// The rejected body must sit above the stage instructions.
		if ri, ii := strings.Index(out, rejectedMD), strings.Index(out, "## Instructions"); ri < 0 || ii < 0 || ri > ii {
			t.Errorf("rejected output not rendered above ## Instructions (rejIdx=%d instrIdx=%d)", ri, ii)
		}
	})

	t.Run("no rejected output renders no rejection heading", func(t *testing.T) {
		task := Task{IdTask: 1, IdRun: 1, Stage: StageDesign, AttemptNo: 1, Branch: "b"}
		out, err := RenderPrompt(task)
		if err != nil {
			t.Fatalf("RenderPrompt error: %v", err)
		}
		if strings.Contains(out, "REJECTED") {
			t.Errorf("no rejection heading expected without RejectedOutput:\n%s", out)
		}
	})
}

func TestRenderPrompt_ImplementationCarriesBranch(t *testing.T) {
	task := Task{
		IdTask:    1,
		IdRun:     1,
		Stage:     StageImplementation,
		AttemptNo: 1,
		Branch:    "agent/b84/i7/abc",
	}
	out, err := RenderPrompt(task)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !strings.Contains(out, "agent/b84/i7/abc") {
		t.Errorf("implementation prompt missing branch name; got:\n%s", out)
	}
}

func TestRenderPrompt_ImplementationFollowsWorkflowLength(t *testing.T) {
	tests := []struct {
		name             string
		task             Task
		expectedContains []string
		expectedMissing  []string
	}{
		{
			name:             "full run with a plan",
			task:             Task{ApprovedImplPlan: "PLAN"},
			expectedContains: []string{"Implement the **Approved implementation plan** above"},
			expectedMissing:  []string{"Implement the task from its **Description**"},
		},
		{
			name:             "full run whose plan failed to load still points at the plan",
			task:             Task{},
			expectedContains: []string{"Implement the **Approved implementation plan** above"},
			expectedMissing:  []string{"Implement the task from its **Description**"},
		},
		{
			name:             "short run",
			task:             Task{IsShortWorkflow: true},
			expectedContains: []string{"Implement the task from its **Description**"},
			expectedMissing:  []string{"Approved implementation plan", "no design"},
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			task := tc.task
			task.IdTask, task.IdRun, task.Stage, task.AttemptNo, task.Branch = 1, 1, StageImplementation, 1, "b"
			out, err := RenderPrompt(task)
			if err != nil {
				t.Fatalf("RenderPrompt error: %v", err)
			}
			for _, want := range tc.expectedContains {
				if !strings.Contains(out, want) {
					t.Errorf("prompt missing %q:\n%s", want, out)
				}
			}
			for _, unwanted := range tc.expectedMissing {
				if strings.Contains(out, unwanted) {
					t.Errorf("prompt must not contain %q:\n%s", unwanted, out)
				}
			}
		})
	}
}

func TestRenderPrompt_ChosenMockup(t *testing.T) {
	t.Run("renders the chosen-mockup instruction when a ref is present", func(t *testing.T) {
		task := Task{
			IdTask: 1, IdRun: 1, Stage: StageImplementationPlan, AttemptNo: 1, Branch: "b",
			ApprovedDesign: "DESIGN", ApprovedMockupRef: "Mockup B",
		}
		out, err := RenderPrompt(task)
		if err != nil {
			t.Fatalf("RenderPrompt error: %v", err)
		}
		if !strings.Contains(out, "Mockup B") {
			t.Errorf("prompt missing chosen mockup ref:\n%s", out)
		}
		if !strings.Contains(out, "Do NOT regenerate") {
			t.Errorf("prompt missing no-re-post instruction:\n%s", out)
		}
	})

	t.Run("omits the mockup section when no ref is chosen", func(t *testing.T) {
		task := Task{IdTask: 1, IdRun: 1, Stage: StageImplementationPlan, AttemptNo: 1, Branch: "b"}
		out, err := RenderPrompt(task)
		if err != nil {
			t.Fatalf("RenderPrompt error: %v", err)
		}
		if strings.Contains(out, "Chosen mockup") {
			t.Errorf("unexpected chosen-mockup section when none chosen:\n%s", out)
		}
	})
}

func TestRenderPrompt_BrainstormingNamesTheNextStage(t *testing.T) {
	tests := []struct {
		name             string
		isShortWorkflow  bool
		expectedContains string
		expectedMissing  string
	}{
		{"full run goes to design", false, "The run advances to the Design stage.", "last chance to ask"},
		{"short run goes straight to implementation", true, "The next stage is the implementation, so this is your last chance to ask questions.", "Design"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			out, err := RenderPrompt(Task{
				IdTask: 1, IdRun: 1, Stage: StageBrainstorming, AttemptNo: 1, Branch: "b",
				IsShortWorkflow: tc.isShortWorkflow,
			})
			if err != nil {
				t.Fatalf("RenderPrompt error: %v", err)
			}
			if !strings.Contains(out, tc.expectedContains) {
				t.Errorf("prompt missing %q:\n%s", tc.expectedContains, out)
			}
			if strings.Contains(out, tc.expectedMissing) {
				t.Errorf("prompt must not contain %q:\n%s", tc.expectedMissing, out)
			}
		})
	}
}

func TestParseStageExecute_ReadsShortWorkflowFlag(t *testing.T) {
	tests := []struct {
		name     string
		bundle   map[string]any
		expected bool
	}{
		{"short run", map[string]any{"isShortWorkflow": true}, true},
		{"full run", map[string]any{"isShortWorkflow": false}, false},
		{"older tracker without the flag", map[string]any{}, false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			task, err := parseStageExecutePayload(stagePayload(tc.bundle))
			if err != nil {
				t.Fatalf("parseStageExecutePayload error: %v", err)
			}
			if task.IsShortWorkflow != tc.expected {
				t.Errorf("IsShortWorkflow = %v, want %v", task.IsShortWorkflow, tc.expected)
			}
		})
	}
}

func TestRenderPrompt_ReleaseNotesListsTheTasksAndAsksForTheNotesAsTheMessage(t *testing.T) {
	out, err := RenderPrompt(Task{
		IdTask: 100, IdRun: 42, IdProject: 3, Stage: StageReleaseNotes, AttemptNo: 1,
		Release: &ReleaseContext{
			Name: "v1.0.4",
			Tag:  "next",
			Sections: []ReleaseSection{
				{Name: "Feature", Issues: []ReleaseIssue{{IdIssuePublic: 104, Title: "Release notes generator"}}},
				{Issues: []ReleaseIssue{{IdIssuePublic: 105, Title: "Bump deps"}}},
			},
		},
	})
	if err != nil {
		t.Fatalf("RenderPrompt error: %v", err)
	}
	for _, want := range []string{
		"RELEASE NOTES stage",
		"**v1.0.4**",
		"### Feature",
		"- #104 Release notes generator",
		"### Other",
		"- #105 Bump deps",
		"the tasks tagged `next`",
		"the list is complete",
		"`message=<the whole release notes>`",
		"without `message_kind`",
		"the structure the skills of this stage give",
		"project_id: 3",
		"id_task=100",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("release notes prompt is missing %q", want)
		}
	}
	for _, unwanted := range []string{"working on issue", "## Issue", "issue_id: ", "## Conversation", "## Released although not closed", "the release has no tasks"} {
		if strings.Contains(out, unwanted) {
			t.Errorf("a release notes prompt has no task, but it contains %q", unwanted)
		}
	}
	if strings.Contains(out, "Commit and **push**") {
		t.Error("a release notes prompt must not ask for a push")
	}
	if strings.Contains(out, "suggest_wiki_change") {
		t.Error("release notes go into the draft, not into a wiki proposal")
	}
}

func TestRenderPrompt_ReleaseNotesListsOpenTasksTheTeamReleases(t *testing.T) {
	out, err := RenderPrompt(Task{IdTask: 1, Stage: StageReleaseNotes, Release: &ReleaseContext{
		Name:       "v2",
		Tag:        "next",
		OpenIssues: []ReleaseIssue{{IdIssuePublic: 7, Title: "Half done"}},
	}})
	if err != nil {
		t.Fatalf("RenderPrompt error: %v", err)
	}
	for _, want := range []string{"## Closed tasks", "(none)", "## Released although not closed", "- #7 Half done", "`outcome=output_submitted`"} {
		if !strings.Contains(out, want) {
			t.Errorf("release notes prompt is missing %q", want)
		}
	}
}

func TestRenderPrompt_ReleaseNotesWithoutTasksEndsWithAnError(t *testing.T) {
	out, err := RenderPrompt(Task{IdTask: 1, Stage: StageReleaseNotes, Release: &ReleaseContext{Name: "v2", Tag: "next"}})
	if err != nil {
		t.Fatalf("RenderPrompt error: %v", err)
	}
	for _, want := range []string{"Do not look for tasks in the tracker", "`error_reason=the release has no tasks`"} {
		if !strings.Contains(out, want) {
			t.Errorf("an empty release prompt is missing %q", want)
		}
	}
	if strings.Contains(out, "`outcome=output_submitted`") {
		t.Error("an empty release has no notes to submit")
	}
}

func TestRenderPrompt_ReleaseNotesNeedsTheRelease(t *testing.T) {
	if _, err := RenderPrompt(Task{IdTask: 1, Stage: StageReleaseNotes}); err == nil {
		t.Fatal("a release notes stage without its release must not render")
	}
}
