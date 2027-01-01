export enum RunView {
    Active = 'active',
    Finished = 'finished'
}

export enum RunState {
    Working = 'working',
    Waiting = 'waiting',
    Queued = 'queued',
    Paused = 'paused',
    Closed = 'closed',
    Done = 'done',
    Failed = 'failed',
    Cancelled = 'cancelled',
    /** A conversation that waits for the next message of its owner. */
    Answered = 'answered'
}

export enum RunKind {
    Issue = 'issue',
    ReleaseNotes = 'release_notes',
    Chat = 'chat',
    Report = 'report'
}

/** The states a run of each view can have. Active runs are listed in the order of theirs. */
export const RUN_STATES: Record<RunView, RunState[]> = {
    [RunView.Active]: [
        RunState.Working,
        RunState.Queued,
        RunState.Waiting,
        RunState.Paused,
        RunState.Closed
    ],
    [RunView.Finished]: [RunState.Done, RunState.Answered, RunState.Failed, RunState.Cancelled]
};
