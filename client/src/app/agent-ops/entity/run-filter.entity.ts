import { RunKind, RunState, RunView } from '../constants/run-list.enum';

/** The runs a list shows; null does not limit it. */
export interface RunFilter {
    view: RunView;
    idUserAgent: number | null;
    idProject: number | null;
    state: RunState | null;
    kind: RunKind | null;
}
