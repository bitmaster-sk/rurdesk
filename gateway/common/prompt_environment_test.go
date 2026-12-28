package common

import (
	"strings"
	"testing"
)

func environmentTask(environment *AgentEnvironment) Task {
	task := skillTask(Skill{Name: "Verification rules", Content: "Run the checks."})
	task.Environment = environment
	return task
}

func renderTestPrompt(t *testing.T, task Task) string {
	t.Helper()
	out, err := RenderPrompt(task)
	if err != nil {
		t.Fatalf("RenderPrompt error: %v", err)
	}
	return out
}

func TestRenderPrompt_ListsThePreparedEnvironment(t *testing.T) {
	out := renderTestPrompt(t, environmentTask(&AgentEnvironment{
		Path:     "/tools/bin",
		Vars:     []string{"TEST_DATABASE_HOST=10.9.8.7", "X_PASSWORD=hidden-value"},
		Tools:    []string{"go 1.27.3", "node 24.22.2"},
		Services: []string{"postgres 127.0.0.1:5432"},
	}))

	for _, want := range []string{
		"\n## Environment\n", "- go 1.27.3\n", "- node 24.22.2\n", "- postgres 127.0.0.1:5432\n",
		"`TEST_DATABASE_HOST`, `X_PASSWORD`",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("prompt is missing %q", want)
		}
	}
	for _, value := range []string{"10.9.8.7", "hidden-value"} {
		if strings.Contains(out, value) {
			t.Errorf("prompt shows the value %q", value)
		}
	}
	skills, environment, instructions := strings.Index(out, "## Skills"), strings.Index(out, "## Environment"), strings.Index(out, "## Instructions")
	if skills >= environment || environment >= instructions {
		t.Errorf("sections out of order: skills %d, environment %d, instructions %d", skills, environment, instructions)
	}
}

func TestRenderPrompt_LeavesOutEmptyPartsOfTheEnvironment(t *testing.T) {
	out := renderTestPrompt(t, environmentTask(&AgentEnvironment{Tools: []string{"uv 0.14.0"}}))

	for _, unwanted := range []string{"Databases", "Variables"} {
		if strings.Contains(out, unwanted) {
			t.Errorf("prompt has %q without a reason", unwanted)
		}
	}
}

func TestRenderPrompt_WithoutEnvironmentStaysTheSame(t *testing.T) {
	if out := renderTestPrompt(t, environmentTask(nil)); strings.Contains(out, "## Environment") {
		t.Error("prompt has an Environment section without an environment")
	}

	design := environmentTask(nil)
	design.Stage = StageDesign
	want := renderTestPrompt(t, design)
	design.Environment = &AgentEnvironment{Tools: []string{"go 1.27.3"}}
	if got := renderTestPrompt(t, design); got != want {
		t.Error("the environment changed the prompt of a design stage")
	}
}

func TestRenderPrompt_PlanningStagesKnowTheEnvironmentOfTheImplementation(t *testing.T) {
	for _, stage := range []string{StageBrainstorming, StageDesign, StageImplementationPlan} {
		task := environmentTask(nil)
		task.Stage = stage
		task.PlannedEnvironment = &AgentEnvironment{Tools: []string{"go 1.27.3"}, Services: []string{"postgres 127.0.0.1:5432"}}
		out := renderTestPrompt(t, task)
		for _, want := range []string{"\n## Environment\n", "not available in this stage", "- go 1.27.3\n", "- postgres 127.0.0.1:5432\n"} {
			if !strings.Contains(out, want) {
				t.Errorf("%s prompt is missing %q", stage, want)
			}
		}

		task.PlannedEnvironment = &AgentEnvironment{}
		out = renderTestPrompt(t, task)
		if !strings.Contains(out, "not available in this stage") || strings.Contains(out, "Tools:") || strings.Contains(out, "Databases:") {
			t.Errorf("%s prompt of an environment without details is wrong", stage)
		}
	}
}
