import { format, isSameDay } from 'date-fns';
import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { CostFormatter } from 'src/app/agent/entity/cost.formatter';
import { STAGE_LABELS } from 'src/app/agent/model/agent-stage.enum';
import { User } from 'src/app/auth/model/user.model';
import { Project } from 'src/app/project/model/project.model';
import { RunKind, RunState } from '../constants/run-list.enum';
import { WAIT_REASONS } from '../constants/run-wait-reason.constants';
import { AgentRunRow } from '../entity/agent-run-row.entity';
import { AgentRunListItem } from '../model/agent-run-list.model';
import { RunSubjectConverter } from './run-subject.converter';

/** The state as a colour, with a label when the name of the colour does not say it. */
type StateLook = Pick<AgentRunRow, 'state' | 'stateLabel'>;

const LOOKS = new Map<string, StateLook>([
    [RunState.Working, { state: AgentState.Working, stateLabel: null }],
    [RunState.Waiting, { state: AgentState.Waiting, stateLabel: null }],
    [RunState.Queued, { state: AgentState.Queued, stateLabel: null }],
    [RunState.Paused, { state: AgentState.Paused, stateLabel: null }],
    [RunState.Closed, { state: AgentState.Idle, stateLabel: 'AGENT_OPS.RUNS.STATE.CLOSED' }],
    [RunState.Done, { state: AgentState.Done, stateLabel: null }],
    [RunState.Answered, { state: AgentState.Done, stateLabel: 'AGENT_OPS.RUNS.STATE.ANSWERED' }],
    [RunState.Failed, { state: AgentState.Failed, stateLabel: 'AGENT.WORK.REASON.FAILED' }],
    [RunState.Cancelled, { state: AgentState.Idle, stateLabel: 'AGENT_OPS.RUNS.STATE.CANCELLED' }]
]);

const UNKNOWN_LOOK: StateLook = {
    state: AgentState.Idle,
    stateLabel: 'AGENT_OPS.RUNS.STATE.UNKNOWN'
};

const CONVERSATION_KINDS: string[] = [RunKind.Chat, RunKind.Report];

export abstract class AgentRunListConverter {
    /** The colour of a state of a run. */
    public static toAgentState(state: string): AgentState {
        return (LOOKS.get(state) ?? UNKNOWN_LOOK).state;
    }

    public static toRows(
        runs: AgentRunListItem[],
        users: User[],
        projects: Project[],
        now: Date
    ): AgentRunRow[] {
        const usersById = new Map(users.map(user => [user.idUser, user]));
        const projectNames = new Map(projects.map(project => [project.idProject, project.name]));
        return runs.map(run => {
            const agent = usersById.get(run.idUserAgent);
            const look = LOOKS.get(run.state) ?? UNKNOWN_LOOK;
            const hasWorked = run.elapsedMs > 0 || run.runningSince !== null;
            return {
                idRun: run.idRun,
                number: run.idIssuePublic,
                title: RunSubjectConverter.toTitle(run),
                untitled: CONVERSATION_KINDS.includes(run.kind) ? 'AGENT_CHAT.UNTITLED' : null,
                link: RunSubjectConverter.toLink(run),
                project: (run.idProject !== null && projectNames.get(run.idProject)) || null,
                idUserAgent: run.idUserAgent,
                agent: agent?.name ?? null,
                avatarColor: agent?.colorAvatarBg ?? '',
                avatarInitials: agent?.avatarInitials ?? null,
                state: look.state,
                stateLabel: WAIT_REASONS.get(run.waitReason)?.reason ?? look.stateLabel,
                stage: this.toStage(run),
                stages: run.stages,
                elapsedMs: hasWorked ? run.elapsedMs : null,
                runningSince: run.runningSince,
                isStale: run.isStale,
                cost: CostFormatter.format(run.costUsd, run.isCostEstimated),
                finishedAt: run.finishedAt,
                finished: this.toFinished(run.finishedAt, now)
            };
        });
    }

    /** A conversation has no stages, so it is called by its kind. */
    private static toStage(run: AgentRunListItem): string {
        return CONVERSATION_KINDS.includes(run.kind)
            ? `AGENT_OPS.RUNS.KIND.${run.kind.toUpperCase()}`
            : ((STAGE_LABELS as Partial<Record<string, string>>)[run.stage] ?? run.stage);
    }

    private static toFinished(finishedAt: string | null, now: Date): string | null {
        if (finishedAt === null) {
            return null;
        }
        const date = new Date(finishedAt);
        return format(date, isSameDay(date, now) ? 'HH:mm' : 'MMM d, HH:mm');
    }
}
