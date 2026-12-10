import {
    AgentPhase,
    PHASE_BADGE_SEVERITY,
    PHASE_LABELS,
    PhaseBadgeSeverity
} from '../model/agent-phase.enum';
import { AgentRun } from '../model/agent-run.model';

/** How a run's phase reads and which tone it has; a parked run reads as paused. */
export abstract class AgentPhaseView {
    public static labelKey(run: AgentRun): string {
        return run.isParked ? 'AGENT.PHASE.PAUSED' : (PHASE_LABELS[run.phase] ?? run.phase);
    }

    public static severity(run: AgentRun): PhaseBadgeSeverity {
        return run.isParked ? 'warn' : (PHASE_BADGE_SEVERITY[run.phase] ?? 'secondary');
    }

    /** The agent is working right now. */
    public static isLive(run: AgentRun): boolean {
        return !run.isParked && run.phase === AgentPhase.InProgress;
    }
}
