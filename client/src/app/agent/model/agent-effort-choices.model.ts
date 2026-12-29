import { AgentEffort } from './agent-effort.enum';

/** `effortsByModel` leaves out a model with unknown levels; an empty list means there is none to choose. */
export interface AgentEffortChoices {
    effortsByModel: Record<string, AgentEffort[]>;
}
