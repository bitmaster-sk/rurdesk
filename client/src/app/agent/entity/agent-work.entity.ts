import { AgentState } from '../constants/agent-state.enum';
import { AgentStageProgress } from '../model/agent-run.model';

export interface AgentWorkView {
    /** Null for work that is not a task, such as release notes. */
    number: number | null;
    title: string;
    /** Translation key to show for an empty title. */
    untitled?: string | null;
    link: string | null;
    project?: string | null;
    /** Null for work that neither runs nor needs anybody now. */
    state?: AgentState | null;
    stages: Pick<AgentStageProgress, 'stage' | 'status'>[];
    stage: string;
    /** Finished stretches of work, without the wait for a person. */
    elapsedMs: number | null;
    /** Start of the stretch that runs now, not of the whole run. */
    runningSince: string | null;
    /** The running work has not reported for a while. */
    isStale?: boolean;
    /** The user may see only the state of the work. */
    isPrivate?: boolean;
    /** Translation key, shown instead of the state. */
    reason: string | null;
    /** Translation key of what a person should do about the reason. */
    hint?: string | null;
    /** Name of the agent for the hint. */
    agent?: string | null;
}
