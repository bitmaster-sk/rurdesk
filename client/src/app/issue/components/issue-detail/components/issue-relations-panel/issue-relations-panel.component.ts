import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    computed,
    inject,
    input,
    signal,
    viewChild
} from '@angular/core';
import { User } from 'src/app/auth/model/user.model';
import { RelationKind } from 'src/app/issue/constants/relation-kind.enum';
import { RelationGroupConverter } from 'src/app/issue/converter/relation-group.converter';
import { RelationRow } from 'src/app/issue/entity/relation-group.entity';
import { Issue } from 'src/app/issue/model/issue.model';
import { IssueCreateService } from 'src/app/issue/service/issue-create.service';
import { IssueRelationLinkService } from 'src/app/issue/service/issue-relation-link.service';
import { IssueRelationStore } from 'src/app/issue/store/issue-relation.store';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';
import { IssueState } from 'src/app/state/model/issue-state.model';

const TITLE_KEYS: Record<RelationKind, string> = {
    [RelationKind.Parent]: 'ISSUE.RELATIONS.PARENT',
    [RelationKind.Child]: 'ISSUE.RELATIONS.CHILDREN',
    [RelationKind.ScheduledBy]: 'ISSUE.RELATIONS.SCHEDULED_BY',
    [RelationKind.Schedules]: 'ISSUE.RELATIONS.SCHEDULES',
    [RelationKind.Duplicates]: 'ISSUE.RELATIONS.DUPLICATES',
    [RelationKind.RelatesTo]: 'ISSUE.RELATIONS.RELATES_TO'
};

/** The relations of the open task: its parent, children, schedule links, duplicates and related tasks. */
@Component({
    selector: 'app-issue-relations-panel',
    templateUrl: './issue-relations-panel.component.html',
    styleUrls: ['./issue-relations-panel.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class IssueRelationsPanelComponent {
    public readonly issue = input.required<Issue>();
    public readonly states = input<IssueState[]>([]);
    public readonly usersMap = input<ReadonlyMap<number, User>>(new Map());
    public readonly canEdit = input(false);
    public readonly canCreate = input(false);

    private readonly store = inject(IssueRelationStore);
    private readonly link = inject(IssueRelationLinkService);
    private readonly issueCreate = inject(IssueCreateService);
    private readonly announcer = inject(LiveAnnouncer);
    private readonly i18n = inject(I18nService);

    private readonly header = viewChild.required<ElementRef<HTMLElement>>('header');

    protected readonly TITLE_KEYS = TITLE_KEYS;
    /** The relation kind the open dialog starts with. */
    protected readonly dialog = signal<RelationKind | null>(null);

    protected readonly groups = computed(() =>
        RelationGroupConverter.toGroups(
            this.store.relations(),
            this.issue().idIssuePublic,
            new Map(this.states().map(state => [state.idState, state])),
            this.usersMap()
        )
    );
    protected readonly count = computed(() =>
        this.groups().reduce((sum, group) => sum + group.rows.length, 0)
    );
    private readonly hasParent = computed(() =>
        this.groups().some(group => group.kind === RelationKind.Parent)
    );

    protected readonly isExpanded = signal(false);

    protected readonly addItems = computed<UiMenuItem[]>(() => [
        ...(this.canCreate()
            ? [
                  {
                      labelKey: 'ISSUE.RELATIONS.CREATE_NEW',
                      icon: 'plus',
                      command: () => this.onCreateNew(RelationKind.Child)
                  }
              ]
            : []),
        ...(this.canEdit()
            ? [
                  {
                      labelKey: 'ISSUE.RELATIONS.ADD_EXISTING',
                      icon: 'link',
                      command: () => this.onAdd()
                  }
              ]
            : [])
    ]);

    protected onToggle(): void {
        this.isExpanded.update(isExpanded => !isExpanded);
    }

    protected onAdd(): void {
        this.dialog.set(RelationKind.RelatesTo);
    }

    protected onCreateNew(kind: RelationKind): void {
        this.dialog.set(null);
        this.issueCreate.open({
            idProject: this.issue().idProject,
            relation: {
                issue: this.issue(),
                kind,
                hasParent: this.hasParent(),
                chooseExisting: chosen => this.dialog.set(chosen)
            }
        });
    }

    protected onRemove(row: RelationRow): void {
        this.link.unlink$(row.relation, this.issue().idIssuePublic).subscribe(() => {
            this.header().nativeElement.focus();
            void this.announcer.announce(this.i18n.instant('ISSUE.RELATIONS.REMOVED'));
        });
    }
}
