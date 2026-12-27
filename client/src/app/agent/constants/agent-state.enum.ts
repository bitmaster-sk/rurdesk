export enum AgentState {
    Working = 'working',
    Waiting = 'waiting',
    Queued = 'queued',
    Paused = 'paused',
    Blocked = 'blocked',
    Failed = 'failed',
    Idle = 'idle',
    Offline = 'offline',
    Done = 'done'
}

export const AGENT_STATE_LABELS: Record<AgentState, string> = {
    [AgentState.Working]: 'AGENT.STATE.WORKING',
    [AgentState.Waiting]: 'AGENT.STATE.WAITING',
    [AgentState.Queued]: 'AGENT.STATE.QUEUED',
    [AgentState.Paused]: 'AGENT.STATE.PAUSED',
    [AgentState.Blocked]: 'AGENT.STATE.BLOCKED',
    [AgentState.Failed]: 'AGENT.STATE.FAILED',
    [AgentState.Idle]: 'AGENT.STATE.IDLE',
    [AgentState.Offline]: 'AGENT.STATE.OFFLINE',
    [AgentState.Done]: 'AGENT.STATE.DONE'
};
