export interface AgentFleetWork {
    idProject: number;
    /** Null for release notes, which carry a release name instead. */
    idIssuePublic: number | null;
    issueTitle: string | null;
    releaseName: string | null;
    stage: string;
}

export interface AgentFleetItem {
    idUserAgent: number;
    state: string;
    isBusy: boolean;
    /** Tasks that wait for a person, newest run first. */
    waiting: AgentFleetWork[];
    /** Null also when the agent works on something the user may not see. */
    working: AgentFleetWork | null;
}
