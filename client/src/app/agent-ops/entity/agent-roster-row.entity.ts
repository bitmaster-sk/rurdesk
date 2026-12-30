import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { AgentWorkView } from 'src/app/agent/entity/agent-work.entity';

export interface AgentRosterRow {
    idUserAgent: number;
    /** Null for an agent that is not among the users. */
    name: string | null;
    avatarColor: string;
    avatarInitials: string | null;
    state: AgentState;
    /** Start of the gateway outage, null unless the agent is offline. */
    offlineSince: string | null;
    /** The agent runs something right now, whatever its state is. */
    isBusy: boolean;
    queueCount: number;
    /** Failed work and then work that waits for a person. */
    exceptions: AgentWorkView[];
    /** The first failed and the first waiting one of the exceptions. */
    mainExceptions: AgentWorkView[];
    working: AgentWorkView | null;
}
