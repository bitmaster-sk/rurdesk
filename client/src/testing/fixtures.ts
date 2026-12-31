import { AgentPhase } from 'src/app/agent/model/agent-phase.enum';
import { AgentEffort, AgentEffortSource } from 'src/app/agent/model/agent-effort.enum';
import { AgentEffortChoices } from 'src/app/agent/model/agent-effort-choices.model';
import { AgentRunStagePlanRes } from 'src/app/agent/model/agent-run-stage-plan.model';
import { AgentStageDefault } from 'src/app/agent/model/agent-stage-options.model';
import { AppStageDefaults } from 'src/app/core/settings/model/app-settings.model';
import { AgentStage } from 'src/app/agent/model/agent-stage.enum';
import { AgentRun, AgentStageProgress } from 'src/app/agent/model/agent-run.model';
import { AgentChatChoices } from 'src/app/agent-dialogue/model/agent-conversation.model';
import { User } from 'src/app/auth/model/user.model';
import { SwimlaneCell } from 'src/app/issue/components/issue-kanban/entity/swimlane-cell.entity';
import { ExtendedIssue } from 'src/app/issue/model/extended-issue.model';
import { IssueRelationDirection } from 'src/app/issue/constants/issue-relation-direction.enum';
import { IssueRelationType } from 'src/app/issue/constants/issue-relation-type.enum';
import { IssueRelationRef, ReadIssueRelationDto } from 'src/app/issue/model/issue-relation.model';
import { Issue } from 'src/app/issue/model/issue.model';
import { Project } from 'src/app/project/model/project.model';
import { Skill } from 'src/app/shared/model/skill.model';
import { IssueType } from 'src/app/issue-type/model/issue-type.model';
import { IssueSeverity } from 'src/app/severity/model/issue-severity.model';
import { IssueState } from 'src/app/state/model/issue-state.model';
import { Tag } from 'src/app/tag/model/tag.model';

export abstract class Fixtures {
    public static agentStageDefaults(
        overrides: Partial<
            Pick<AgentRunStagePlanRes, 'defaultsByStage' | keyof AgentEffortChoices>
        > = {}
    ): Pick<AgentRunStagePlanRes, 'defaultsByStage' | keyof AgentEffortChoices> {
        const fromModel = { effort: null, source: AgentEffortSource.Model };
        return {
            effortsByModel: overrides.effortsByModel ?? {},
            defaultsByStage: {
                [AgentStage.Brainstorming]: { maxTurns: 250, effort: fromModel },
                [AgentStage.Design]: { maxTurns: 250, effort: fromModel },
                [AgentStage.ImplementationPlan]: { maxTurns: 250, effort: fromModel },
                [AgentStage.Implementation]: { maxTurns: 500, effort: fromModel },
                [AgentStage.ReleaseNotes]: { maxTurns: 250, effort: fromModel },
                ...overrides.defaultsByStage
            }
        };
    }

    public static agentChatEfforts(
        overrides: Partial<Omit<AgentChatChoices, 'models' | 'modelDefault'>> = {}
    ): Omit<AgentChatChoices, 'models' | 'modelDefault'> {
        return {
            effortsByModel: {},
            effortDefault: { effort: null, source: AgentEffortSource.Model },
            ...overrides
        };
    }

    public static appAgentStageDefaults(overrides: AppStageDefaults = {}): AppStageDefaults {
        return {
            [AgentStage.Brainstorming]: { maxTurns: 250 },
            [AgentStage.Design]: { maxTurns: 250 },
            [AgentStage.ImplementationPlan]: { maxTurns: 250 },
            [AgentStage.Implementation]: { maxTurns: 500 },
            [AgentStage.ReleaseNotes]: { maxTurns: 250 },
            ...overrides
        };
    }

    public static stageDefault(
        maxTurns: number,
        effort: AgentEffort | null = null,
        source: AgentEffortSource = AgentEffortSource.Model
    ): AgentStageDefault {
        return { maxTurns, effort: { effort, source } };
    }

    public static issue(overrides: Partial<Issue> = {}): Issue {
        return {
            idIssue: 1,
            idIssuePublic: 1,
            idProject: 1,
            idState: null,
            idSeverity: null,
            idIssueType: null,
            title: 'Issue',
            description: '',
            tracked: 0,
            ...overrides
        };
    }

    public static relationRef(overrides: Partial<IssueRelationRef> = {}): IssueRelationRef {
        return {
            idIssuePublic: 1,
            title: `Task ${overrides.idIssuePublic ?? 1}`,
            idSeverity: null,
            idState: null,
            assignedTo: null,
            updateAt: '2026-01-01T00:00:00Z',
            qualityScore: null,
            ...overrides
        };
    }

    public static relation(overrides: Partial<ReadIssueRelationDto> = {}): ReadIssueRelationDto {
        return {
            idProject: 1,
            idIssueRelation: 1,
            relationType: IssueRelationType.RelatesTo,
            relationSubType: null,
            lagMinutes: null,
            direction: IssueRelationDirection.Outbound,
            label: 'relates_to',
            inverseLabel: 'relates_to',
            from: Fixtures.relationRef({ idIssuePublic: 1 }),
            to: Fixtures.relationRef({ idIssuePublic: 2 }),
            createdAt: '2026-01-01T00:00:00Z',
            createdBy: 1,
            ...overrides
        };
    }

    public static extendedIssue(overrides: Partial<ExtendedIssue> = {}): ExtendedIssue {
        return {
            ...Fixtures.issue(overrides),
            state: undefined,
            severity: undefined,
            issueType: undefined,
            assignedToUser: undefined,
            ...overrides
        };
    }

    public static swimlaneCell(
        overrides: Partial<SwimlaneCell> & Pick<SwimlaneCell, 'state'>
    ): SwimlaneCell {
        return {
            user: undefined,
            tiles: [],
            total: 0,
            cursor: null,
            loading: false,
            ...overrides
        };
    }

    public static user(overrides: Partial<User> = {}): User {
        return {
            idUser: 1,
            name: 'Ada',
            email: 'ada@test.sk',
            colorAvatarBg: '#123456',
            isAgent: false,
            ...overrides
        };
    }

    public static agent(overrides: Partial<User> = {}): User {
        return Fixtures.user({
            idUser: 8,
            name: 'ci-agent',
            email: 'ci-agent@test.sk',
            isAgent: true,
            ...overrides
        });
    }

    public static project(overrides: Partial<Project> = {}): Project {
        return { idProject: 7, name: 'rurdesk', color: '#1a3263', ...overrides };
    }

    public static skill(overrides: Partial<Skill> = {}): Skill {
        return {
            idSkill: 1,
            name: 'Verification rules',
            description: 'checks',
            content: 'body',
            isBuiltin: true,
            isEdited: false,
            createdAt: '2026-08-24T10:00:00Z',
            updatedAt: '2026-08-24T10:00:00Z',
            ...overrides
        };
    }

    public static agentRun(overrides: Partial<AgentRun> = {}): AgentRun {
        return {
            idRun: 55,
            idIssue: 10,
            idRelease: null,
            idProject: 7,
            idUserAgent: 8,
            idGitIntegration: null,
            phase: AgentPhase.Queued,
            stagePlan: { stages: [] },
            queuePosition: null,
            prUrl: null,
            prHostType: null,
            prId: null,
            branchName: null,
            errorMessage: null,
            startedAt: null,
            finishedAt: null,
            createdAt: '2026-08-24T10:00:00Z',
            ...overrides
        };
    }

    public static stageProgress(overrides: Partial<AgentStageProgress> = {}): AgentStageProgress {
        return {
            stage: 'brainstorming',
            status: 'pending',
            attempts: 0,
            tokensUsed: 0,
            toolCallsCount: 0,
            durationMs: 0,
            inputTokens: 0,
            outputTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
            costUsd: null,
            costEstimated: false,
            ...overrides
        };
    }

    public static state(overrides: Partial<IssueState> = {}): IssueState {
        return {
            idState: 1,
            idProject: 10,
            name: 'New',
            start: true,
            final: false,
            protected: false,
            orderRank: 0,
            ...overrides
        };
    }

    public static severity(overrides: Partial<IssueSeverity> = {}): IssueSeverity {
        return {
            idSeverity: 1,
            idProject: 10,
            title: 'High',
            color: '#d32f2f',
            protected: false,
            orderRank: 0,
            ...overrides
        };
    }

    public static issueType(overrides: Partial<IssueType> = {}): IssueType {
        return {
            idIssueType: 1,
            idProject: 10,
            name: 'Bug',
            protected: false,
            orderRank: 0,
            ...overrides
        };
    }

    public static tag(overrides: Partial<Tag> = {}): Tag {
        return {
            idTag: 1,
            idProject: 10,
            name: 'backend',
            color: '#2196f3',
            orderRank: 0,
            issueCount: 0,
            ...overrides
        };
    }
}
