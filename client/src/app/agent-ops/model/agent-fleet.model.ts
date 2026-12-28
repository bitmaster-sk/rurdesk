export interface AgentFleetWork {
    idProject: number;
    /** Null for release notes, which carry a release name instead. */
    idIssuePublic: number | null;
    issueTitle: string | null;
    idRelease: number | null;
    releaseName: string | null;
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
    state: string;
    isBusy: boolean;
    /** Number of runs that are ready to start. */
    queueCount: number;
    /** Work that waits for a person, newest run first and open pull requests last. */
    waiting: AgentFleetWork[];
    /** Work whose latest run failed, newest run first. */
    failed: AgentFleetWork[];
    /** Null also when the agent works on something the user may not see. */
    working: AgentFleetWork | null;
}
