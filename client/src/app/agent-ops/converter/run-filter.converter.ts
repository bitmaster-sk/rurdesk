import { ParamMap, Params } from '@angular/router';
import { RUN_STATES, RunKind, RunView } from '../constants/run-list.enum';
import { RunFilter } from '../entity/run-filter.entity';
import { AgentRunListItem } from '../model/agent-run-list.model';

/** The filter of the runs and its parameters in the address of the page. */
export abstract class RunFilterConverter {
    /** Values that are not valid do not limit the list. */
    public static toFilter(params: ParamMap): RunFilter {
        const view = this.toOneOf(params.get('view'), Object.values(RunView)) ?? RunView.Active;
        return {
            view,
            idUserAgent: this.toId(params.get('agent')),
            idProject: this.toId(params.get('project')),
            state: this.toOneOf(params.get('state'), RUN_STATES[view]),
            kind: this.toOneOf(params.get('kind'), Object.values(RunKind))
        };
    }

    /** Leaves out what does not limit the list. */
    public static toParams(filter: RunFilter): Params {
        return {
            ...(filter.view !== RunView.Active && { view: filter.view }),
            ...(filter.idUserAgent !== null && { agent: `${filter.idUserAgent}` }),
            ...(filter.idProject !== null && { project: `${filter.idProject}` }),
            ...(filter.state !== null && { state: filter.state }),
            ...(filter.kind !== null && { kind: filter.kind })
        };
    }

    public static matches(run: AgentRunListItem, filter: RunFilter): boolean {
        const state: string | null = filter.state;
        const kind: string | null = filter.kind;
        return (
            run.isFinished === (filter.view === RunView.Finished) &&
            (filter.idUserAgent === null || run.idUserAgent === filter.idUserAgent) &&
            (filter.idProject === null || run.idProject === filter.idProject) &&
            (state === null || run.state === state) &&
            (kind === null || run.kind === kind)
        );
    }

    /** The view alone is not a limit. */
    public static isLimited(filter: RunFilter): boolean {
        return [filter.idUserAgent, filter.idProject, filter.state, filter.kind].some(
            value => value !== null
        );
    }

    /** The whole view. */
    public static withoutLimits(filter: RunFilter): RunFilter {
        return { view: filter.view, idUserAgent: null, idProject: null, state: null, kind: null };
    }

    private static toOneOf<T extends string>(value: string | null, allowed: T[]): T | null {
        return allowed.find(item => item === value) ?? null;
    }

    private static toId(value: string | null): number | null {
        const id = value !== null && /^[1-9]\d*$/.test(value) ? Number(value) : 0;
        return id > 0 && Number.isSafeInteger(id) ? id : null;
    }
}
