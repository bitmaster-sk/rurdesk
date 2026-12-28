import { AgentState } from '../constants/agent-state.enum';
import { AgentStageProgress } from '../model/agent-run.model';

export interface AgentWorkView {
    /** Null for work that is not a task, such as release notes. */
    number: number | null;
    title: string;
    link: string | null;
    project?: string | null;
    /** Set where the work does not share the state of its agent. */
    state?: AgentState | null;
    stages: Pick<AgentStageProgress, 'stage' | 'status'>[];
    stage: string;
    /** Finished stretches of work, without the wait for a person. */
    elapsedMs: number | null;
    /** Start of the stretch that runs now, not of the whole run. */
    runningSince: string | null;
    /** The running work has not reported for a while. */
    isStale?: boolean;
    /** Text or translation key. */
    reason: string | null;
    /** Translation key of what a person should do about the reason. */
    hint?: string | null;
    /** Name of the agent for the hint. */
    agent?: string | null;
}
