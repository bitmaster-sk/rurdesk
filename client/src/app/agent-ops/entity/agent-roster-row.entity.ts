import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { AgentWorkView } from 'src/app/agent/entity/agent-work.entity';

export interface AgentRosterRow {
    idUserAgent: number;
    /** Null for an agent that is not among the users. */
    name: string | null;
    avatarColor: string;
    avatarInitials: string | null;
    state: AgentState;
    /** Translation key that replaces the text of the state. */
    stateLabel: string | null;
    waiting: AgentWorkView[];
    working: AgentWorkView | null;
    /** An agent that waits also works on something the user may not see. */
    isHiddenWork: boolean;
}
