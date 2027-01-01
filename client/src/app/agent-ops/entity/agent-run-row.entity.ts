import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { AgentStageProgress } from 'src/app/agent/model/agent-run.model';

export interface AgentRunRow {
    idRun: number;
    /** Null for a run without a task. */
    number: number | null;
    title: string;
    /** Translation key to show for an empty title. */
    untitled: string | null;
    link: string | null;
    project: string | null;
    idUserAgent: number;
    /** Null for an agent that is not among the users. */
    agent: string | null;
    avatarColor: string;
    avatarInitials: string | null;
    /** Gives the colour of the state. */
    state: AgentState;
    /** Translation key, shown instead of the name of the state. */
    stateLabel: string | null;
    /** Translation key, or the name of a stage without one. */
    stage: string;
    stages: Pick<AgentStageProgress, 'stage' | 'status'>[];
    /** Null for a run that has not worked yet. */
    elapsedMs: number | null;
    runningSince: string | null;
    isStale: boolean;
    cost: string | null;
    finishedAt: string | null;
    finished: string | null;
}
