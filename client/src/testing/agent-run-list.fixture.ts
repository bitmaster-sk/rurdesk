import { AgentRunListItem } from 'src/app/agent-ops/model/agent-run-list.model';

/** An active run of a task that waits for approval. */
export function listedRun(idRun: number, values: Partial<AgentRunListItem> = {}): AgentRunListItem {
    return {
        idRun,
        kind: 'issue',
        isFinished: false,
        state: 'waiting',
        waitReason: 'approval',
        idUserAgent: 5,
        idProject: 1,
        idIssuePublic: idRun + 100,
        issueTitle: `Task ${idRun}`,
        idRelease: null,
        releaseName: null,
        idConversation: null,
        conversationTitle: null,
        idReport: null,
        reportName: null,
        stage: 'design',
        stages: [],
        elapsedMs: 60_000,
        runningSince: null,
        isStale: false,
        costUsd: 1.42,
        isCostEstimated: false,
        createdAt: '2026-12-30T10:00:00Z',
        finishedAt: null,
        ...values
    };
}

export function finishedRun(
    idRun: number,
    finishedAt: string,
    values: Partial<AgentRunListItem> = {}
): AgentRunListItem {
    return listedRun(idRun, {
        isFinished: true,
        state: 'done',
        waitReason: null,
        finishedAt,
        ...values
    });
}
