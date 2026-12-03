import { IssueState } from 'src/app/state/model/issue-state.model';
import { IssuesFilterParams } from '../components/filter/issue-filter.entity';

/** The task table's default filter: closed (final) states are hidden. */
export abstract class IssueTableFilter {
    /** Conditions that narrow the list; hiding closed states by default is not one. */
    public static activeCount(filter: IssuesFilterParams, states: readonly IssueState[]): number {
        const conditions = [
            !!filter.title?.trim(),
            !!(filter.createAtWithin || filter.createAtFrom || filter.createAtTo),
            !!(filter.updateAtWithin || filter.updateAtFrom || filter.updateAtTo),
            !!filter.idsTag?.length,
            !!filter.idsSeverity?.length,
            !!filter.idsIssueType?.length,
            !!filter.idsAssignedTo?.length,
            !!filter.idsState?.length && !IssueTableFilter.isDefaultState(filter, states)
        ];
        return conditions.filter(Boolean).length;
    }

    private static isDefaultState(
        filter: IssuesFilterParams,
        states: readonly IssueState[]
    ): boolean {
        const open = IssueTableFilter.openStates(states);
        const ids = filter.idsState ?? [];
        return (
            !!filter.stateUnset &&
            ids.length === open.length &&
            ids.every(idState => open.includes(idState))
        );
    }

    private static openStates(states: readonly IssueState[]): number[] {
        return states.filter(state => !state.final).map(state => state.idState);
    }
}
