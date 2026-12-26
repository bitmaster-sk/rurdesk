import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { IssueRelationStore } from 'src/app/issue/store/issue-relation.store';

/** The way up from the open task to its parents. */
@Component({
    selector: 'app-issue-breadcrumb',
    templateUrl: './issue-breadcrumb.component.html',
    styleUrls: ['./issue-breadcrumb.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class IssueBreadcrumbComponent {
    private readonly store = inject(IssueRelationStore);

    public readonly idProject = input.required<number>();
    public readonly isParentOnly = input(false);

    protected readonly path = computed(() => {
        const ancestors = this.store.ancestors();
        return this.isParentOnly() ? ancestors.slice(-1) : ancestors;
    });
}
