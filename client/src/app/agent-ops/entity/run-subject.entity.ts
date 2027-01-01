/** What a run is about, as every list of runs gets it. */
export interface RunSubject {
    idProject: number | null;
    /** Null for a run without a task. */
    idIssuePublic: number | null;
    issueTitle: string | null;
    idRelease: number | null;
    releaseName: string | null;
    idConversation?: number | null;
    conversationTitle?: string | null;
    idReport?: number | null;
    reportName?: string | null;
}
