import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { UiTableSortEvent } from 'src/app/ui/components/table/table-sort.directive';

interface IssueSortField {
    column: string;
    labelKey: string;
    /** Labels of the ascending and the descending direction. */
    directionKeys: [string, string];
}

const RANK: [string, string] = ['ISSUE.SORT.LIST_ORDER', 'ISSUE.SORT.REVERSE_ORDER'];
const NUMBER: [string, string] = ['ISSUE.SORT.LOWEST_FIRST', 'ISSUE.SORT.HIGHEST_FIRST'];
const TEXT: [string, string] = ['ISSUE.SORT.A_TO_Z', 'ISSUE.SORT.Z_TO_A'];

export const ISSUE_SORT_FIELDS: readonly IssueSortField[] = [
    { column: 'idIssue', labelKey: 'ISSUE.SORT.ID', directionKeys: NUMBER },
    { column: 'issueType', labelKey: 'ISSUE_TYPE.SINGULAR', directionKeys: RANK },
    { column: 'title', labelKey: 'TITLE', directionKeys: TEXT },
    { column: 'severity', labelKey: 'SEVERITY.SINGULAR', directionKeys: RANK },
    { column: 'state', labelKey: 'STATE.SINGULAR', directionKeys: RANK },
    { column: 'assignedToName', labelKey: 'ISSUE.ASSIGNED.TO', directionKeys: TEXT },
    {
        column: 'updateAt',
        labelKey: 'UPDATED.AT',
        directionKeys: ['ISSUE.SORT.OLDEST_FIRST', 'ISSUE.SORT.NEWEST_FIRST']
    },
    { column: 'qualityScore', labelKey: 'QUALITY.SINGULAR', directionKeys: NUMBER }
];

/** Sort without column headers: direction on top, field below; every tap applies. */
@Component({
    selector: 'app-issue-sort-panel',
    templateUrl: './issue-sort-panel.component.html',
    styleUrls: ['./issue-sort-panel.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class IssueSortPanelComponent {
    public readonly sortField = input.required<string>();
    public readonly sortOrder = input.required<1 | -1>();

    public readonly sortChange = output<UiTableSortEvent>();

    protected readonly fields = ISSUE_SORT_FIELDS;

    protected readonly directionKeys = computed(
        () =>
            ISSUE_SORT_FIELDS.find(field => field.column === this.sortField())?.directionKeys ??
            NUMBER
    );

    protected onDirection(sortOrder: 1 | -1): void {
        this.sortChange.emit({ sortField: this.sortField(), sortOrder });
    }

    protected onField(sortField: string): void {
        this.sortChange.emit({ sortField, sortOrder: this.sortOrder() });
    }
}
