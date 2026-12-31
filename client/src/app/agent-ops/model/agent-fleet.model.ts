export interface AgentFleetWork {
    idProject: number | null;
    /** Null for release notes, which carry a release name instead. */
    idIssuePublic: number | null;
    issueTitle: string | null;
    idRelease: number | null;
    releaseName: string | null;
    /** Set only for a conversation of the user. */
    idConversation: number | null;
    conversationTitle: string | null;
    /** Set only when the conversation of the user is about a report. */
    idReport: number | null;
    reportName: string | null;
    stage: string;
    /** Finished stretches of work, without the wait for a person. */
    elapsedMs: number;
    runningSince: string | null;
    /** The running work has not reported for a while. */
    isStale: boolean;
    /** Null for work that does not wait for a person. */
    waitReason: string | null;
}

export interface AgentFleetItem {
    idUserAgent: number;
    /** The state, isBusy and queueCount count all work, also what the user may not see. */
    state: string;
    /** Start of the gateway outage, null unless the agent is offline. */
    offlineSince: string | null;
    isBusy: boolean;
    /** Number of runs that are ready to start. */
    queueCount: number;
    /** Work that waits for a person, newest run first and open pull requests last. */
    waiting: AgentFleetWork[];
    /** Work whose latest run failed, newest run first. */
    failed: AgentFleetWork[];
    /** Null also when the agent works on something the user may not see. */
    working: AgentFleetWork | null;
    isHiddenWaiting: boolean;
    isHiddenFailed: boolean;
}

export interface AgentFleetNotice {
    /** The agents are the whole fleet and replace the known ones. */
    isFull: boolean;
    agents: AgentFleetItem[];
    idsRemoved: number[];
}
