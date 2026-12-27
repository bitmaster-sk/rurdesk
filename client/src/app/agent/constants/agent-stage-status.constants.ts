import { AgentStageStatus } from '../model/agent-run.model';

export const STAGE_STATUS_KEY: Record<AgentStageStatus, string> = {
    pending: 'AGENT.TIMELINE.STATUS.PENDING',
    active: 'AGENT.TIMELINE.STATUS.ACTIVE',
    done: 'AGENT.TIMELINE.STATUS.DONE',
    awaiting_approval: 'AGENT.TIMELINE.STATUS.AWAITING_APPROVAL',
    failed: 'AGENT.TIMELINE.STATUS.FAILED',
    skipped: 'AGENT.TIMELINE.STATUS.SKIPPED'
};
