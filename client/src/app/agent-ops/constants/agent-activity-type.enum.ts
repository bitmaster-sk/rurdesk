export enum AgentActivityType {
    Started = 'started',
    StageCompleted = 'stage_completed',
    WaitingAnswer = 'waiting_answer',
    WaitingApproval = 'waiting_approval',
    Approved = 'approved',
    FeedbackSent = 'feedback_sent',
    Queued = 'queued',
    Resumed = 'resumed',
    PrReady = 'pr_ready',
    PrMerged = 'pr_merged',
    PrClosed = 'pr_closed',
    Done = 'done',
    Failed = 'failed',
    Cancelled = 'cancelled',
    Other = 'other'
}
