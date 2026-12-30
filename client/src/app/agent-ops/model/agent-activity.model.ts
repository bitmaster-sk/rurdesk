export interface AgentActivityItem {
    idEvent: number;
    createdAt: string;
    type: string;
    /** Null for a queued run and for one that had no task yet. */
    stage: string | null;
    idUserAgent: number;
    /** The person or the agent that stepped in, null for the work of the agent and the system. */
    idUser: number | null;
    idProject: number | null;
    idIssuePublic: number | null;
    issueTitle: string | null;
    idRelease: number | null;
    releaseName: string | null;
}

export interface AgentActivityPage {
    items: AgentActivityItem[];
    /** Null on the last page. */
    nextCursor: string | null;
}
