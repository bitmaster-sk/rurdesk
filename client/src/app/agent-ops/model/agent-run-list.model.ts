import { AgentStageProgress } from 'src/app/agent/model/agent-run.model';
import { LivePageRes } from './live-page.model';

export interface AgentRunListItem {
    idRun: number;
    kind: string;
    isFinished: boolean;
    state: string;
    /** Null for a run that does not wait for a person. */
    waitReason: string | null;
    idUserAgent: number;
    idProject: number | null;
    idIssuePublic: number | null;
    issueTitle: string | null;
    idRelease: number | null;
    releaseName: string | null;
    /** Null also for a conversation about a report the user may no longer see. */
    idConversation: number | null;
    conversationTitle: string | null;
    idReport: number | null;
    reportName: string | null;
    stage: string;
    /** Empty for a conversation. */
    stages: Pick<AgentStageProgress, 'stage' | 'status'>[];
    /** Finished stretches of work, without the wait for a person. */
    elapsedMs: number;
    runningSince: string | null;
    /** The running work has not reported for a while. */
    isStale: boolean;
    /** Null when the cost is not known. */
    costUsd: number | null;
    isCostEstimated: boolean;
    createdAt: string;
    /** Finished runs are ordered by it; null for an active run. */
    finishedAt: string | null;
}

export type AgentRunListPage = LivePageRes<AgentRunListItem>;

export interface AgentRunListNotice {
    /** Whole runs, which replace the known ones. */
    runs: AgentRunListItem[];
    idsRemoved: number[];
}
