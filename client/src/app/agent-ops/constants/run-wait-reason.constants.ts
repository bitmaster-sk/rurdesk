import { AgentWorkView } from 'src/app/agent/entity/agent-work.entity';

/** Translation keys of a reason and of what a person should do about it. */
export type WorkReason = Pick<AgentWorkView, 'reason' | 'hint'>;

export const WAIT_REASON_MERGE = 'merge';

export const WAIT_REASONS = new Map<string | null, WorkReason>([
    ['answer', { reason: 'AGENT.WORK.REASON.ANSWER', hint: 'AGENT.WORK.HINT.ANSWER' }],
    ['approval', { reason: 'AGENT.WORK.REASON.APPROVAL', hint: 'AGENT.WORK.HINT.APPROVAL' }],
    [WAIT_REASON_MERGE, { reason: 'AGENT.WORK.REASON.MERGE', hint: 'AGENT.WORK.HINT.MERGE' }],
    ['pr_closed', { reason: 'AGENT.WORK.REASON.PR_CLOSED', hint: 'AGENT.WORK.HINT.PR_CLOSED' }]
]);
