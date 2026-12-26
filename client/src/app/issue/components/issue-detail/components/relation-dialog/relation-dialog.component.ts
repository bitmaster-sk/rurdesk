import { LiveAnnouncer } from '@angular/cdk/a11y';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    OnInit,
    computed,
    inject,
    input,
    output,
    signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
    Observable,
    Subject,
    Subscription,
    catchError,
    debounceTime,
    forkJoin,
    map,
    of,
    startWith,
    switchMap
} from 'rxjs';
import { IssueRelationApi } from 'src/app/issue/api/issue-relation.api.service';
import { IssueApi } from 'src/app/issue/api/issue.api.service';
import { GanttSummaryChoice } from 'src/app/issue/components/issue-gantt/constants/gantt-summary-choice.enum';
import { RelationKind } from 'src/app/issue/constants/relation-kind.enum';
import { RelationDraftConverter } from 'src/app/issue/converter/relation-draft.converter';
import { RelationErrorConverter } from 'src/app/issue/converter/relation-error.converter';
import { RelationGroupConverter } from 'src/app/issue/converter/relation-group.converter';
import { RemainingWorkConverter } from 'src/app/issue/converter/remaining-work.converter';
import { RelationDraft } from 'src/app/issue/entity/relation-draft.entity';
import { RelationMessage } from 'src/app/issue/entity/relation-message.entity';
import { RemainingWorkDto } from 'src/app/issue/model/issue-relation.model';
import { Issue } from 'src/app/issue/model/issue.model';
import { IssueRelationLinkService } from 'src/app/issue/service/issue-relation-link.service';
import { IssueRelationStore } from 'src/app/issue/store/issue-relation.store';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { IssueState } from 'src/app/state/model/issue-state.model';

const SEARCH_DELAY_MS = 250;
const HIT_LIMIT = 20;

/** Links the open task with an existing one. */
@Component({
    selector: 'app-relation-dialog',
    templateUrl: './relation-dialog.component.html',
    styleUrls: ['./relation-dialog.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class RelationDialogComponent implements OnInit {
    public readonly issue = input.required<Issue>();
    public readonly states = input<IssueState[]>([]);
    public readonly initialKind = input(RelationKind.RelatesTo);
    public readonly canCreate = input(false);
    public readonly closed = output<void>();
    public readonly newRequested = output<RelationKind>();

    private readonly issueApi = inject(IssueApi);
    private readonly relationApi = inject(IssueRelationApi);
    private readonly link = inject(IssueRelationLinkService);
    private readonly store = inject(IssueRelationStore);
    private readonly i18n = inject(I18nService);
    private readonly announcer = inject(LiveAnnouncer);
    private readonly destroyRef = inject(DestroyRef);

    private readonly query$ = new Subject<string>();
    private parentCheck: Subscription | null = null;

    protected readonly draft = signal<RelationDraft>(
        RelationDraftConverter.toDraft(RelationKind.RelatesTo)
    );
    protected readonly hits = signal<Issue[] | null>(null);
    protected readonly chosen = signal<Issue | null>(null);
    protected readonly error = signal<RelationMessage | null>(null);
    private readonly hasOtherParent = signal(false);
    protected readonly isCheckingParent = signal(false);
    protected readonly isSaving = signal(false);
    protected readonly isEstimateAsked = signal(false);

    private readonly statesMap = computed(
        () => new Map(this.states().map(state => [state.idState, state]))
    );
    private readonly own = computed(() =>
        this.store
            .relations()
            .filter(
                relation =>
                    RelationGroupConverter.ownerOf(relation).idIssuePublic ===
                    this.issue().idIssuePublic
            )
    );
    protected readonly hasParent = computed(() =>
        this.own().some(relation => RelationGroupConverter.kindOf(relation) === RelationKind.Parent)
    );
    protected readonly linkedIds = computed(
        () =>
            new Set(
                this.own()
                    .filter(
                        relation => RelationGroupConverter.kindOf(relation) === this.draft().kind
                    )
                    .map(relation => RelationGroupConverter.otherOf(relation).idIssuePublic)
            )
    );

    /** The task that becomes the parent, when the relation has one. */
    protected readonly parent = computed<Issue | null>(() => {
        const kind = this.draft().kind;
        return kind === RelationKind.Parent
            ? this.chosen()
            : kind === RelationKind.Child
              ? this.issue()
              : null;
    });
    protected readonly canSave = computed(
        () =>
            this.chosen() !== null &&
            !this.hasOtherParent() &&
            !this.isCheckingParent() &&
            !this.isSaving() &&
            RelationDraftConverter.toOptions(this.draft()) !== null
    );

    protected readonly canClose = (): boolean => !this.isSaving();

    public ngOnInit(): void {
        const kind = this.initialKind();
        this.draft.set(
            RelationDraftConverter.toDraft(
                kind === RelationKind.Parent && this.hasParent() ? RelationKind.RelatesTo : kind
            )
        );
        this.query$
            .pipe(
                debounceTime(SEARCH_DELAY_MS),
                startWith(''),
                switchMap(query => this.search$(query)),
                takeUntilDestroyed(this.destroyRef)
            )
            .subscribe(hits => this.hits.set(hits));
        this.destroyRef.onDestroy(() => this.parentCheck?.unsubscribe());
    }

    protected stateOf(issue: Issue): IssueState | undefined {
        return issue.idState === null ? undefined : this.statesMap().get(issue.idState);
    }

    protected onSearch(event: Event): void {
        if (event.target instanceof HTMLInputElement) {
            this.query$.next(event.target.value.trim());
        }
    }

    protected onDraftChange(draft: RelationDraft): void {
        const isKindChanged = draft.kind !== this.draft().kind;
        this.draft.set(draft);
        if (isKindChanged) {
            this.check();
        }
    }

    protected onChoose(issue: Issue): void {
        this.chosen.set(issue);
        this.check();
    }

    protected onSave(): void {
        const chosen = this.chosen();
        const parent = this.parent();
        if (!chosen || !this.canSave()) {
            return;
        }
        if (this.error() && this.draft().kind === RelationKind.Child) {
            this.check(() => this.onSave());
            return;
        }
        const child = parent === chosen ? this.issue() : chosen;
        if (parent && RemainingWorkConverter.isAsked(parent, child)) {
            this.isEstimateAsked.set(true);
            return;
        }
        this.save();
    }

    protected onEstimateChosen(choice: GanttSummaryChoice): void {
        this.isEstimateAsked.set(false);
        const parent = this.parent();
        this.save(
            parent && choice === GanttSummaryChoice.MoveToSubtask
                ? RemainingWorkConverter.toDto(
                      parent.title,
                      this.i18n.instant('ISSUE.GANTT.REMAINING_WORK')
                  )
                : undefined
        );
    }

    private save(remainingWork?: RemainingWorkDto): void {
        const chosen = this.chosen();
        const options = RelationDraftConverter.toOptions(this.draft());
        if (!chosen || !options) {
            return;
        }
        this.error.set(null);
        this.isSaving.set(true);
        this.link
            .link$({
                ...options,
                idProject: this.issue().idProject,
                idOpen: this.issue().idIssuePublic,
                idOther: chosen.idIssuePublic,
                remainingWork
            })
            .subscribe({
                next: () => {
                    this.isSaving.set(false);
                    void this.announcer.announce(this.i18n.instant('ISSUE.RELATIONS.ADDED'));
                    this.closed.emit();
                },
                error: error => {
                    this.isSaving.set(false);
                    this.error.set(
                        RelationErrorConverter.toMessage(error, options.kind, chosen.idIssuePublic)
                    );
                }
            });
    }

    /** Setting a parent replaces the one a subtask already has, so that is refused here. */
    private check(onFree?: () => void): void {
        this.parentCheck?.unsubscribe();
        this.error.set(null);
        this.hasOtherParent.set(false);
        this.isCheckingParent.set(false);
        const chosen = this.chosen();
        if (chosen && this.linkedIds().has(chosen.idIssuePublic)) {
            this.chosen.set(null);
            return;
        }
        if (!chosen || this.draft().kind !== RelationKind.Child) {
            return;
        }
        this.isCheckingParent.set(true);
        this.parentCheck = this.relationApi
            .loadForIssue$(this.issue().idProject, chosen.idIssuePublic)
            .subscribe({
                next: relations => {
                    this.isCheckingParent.set(false);
                    const parent = relations.find(
                        relation =>
                            RelationGroupConverter.kindOf(relation) === RelationKind.Parent &&
                            relation.to.idIssuePublic === chosen.idIssuePublic
                    )?.from;
                    if (!parent) {
                        onFree?.();
                    } else {
                        this.hasOtherParent.set(true);
                        this.error.set({
                            key: 'ISSUE.RELATIONS.ERROR.HAS_PARENT',
                            params: { id: chosen.idIssuePublic, parent: parent.idIssuePublic }
                        });
                    }
                },
                error: () => {
                    this.isCheckingParent.set(false);
                    this.chosen.set(null);
                }
            });
    }

    private search$(query: string): Observable<Issue[]> {
        const load$ = (filter: {
            title?: string;
            idsIssuePublic?: number[];
        }): Observable<Issue[]> =>
            this.issueApi
                .loadPage$(
                    {
                        idProject: this.issue().idProject,
                        orderColumn: 'createAt',
                        orderDirection: 'desc',
                        ...filter
                    },
                    HIT_LIMIT,
                    null
                )
                .pipe(map(result => result.items));
        const number = /^#?(\d{1,9})$/.exec(query)?.[1];
        const byTitle$ = load$(query ? { title: query } : {});
        const found$ = number
            ? forkJoin([load$({ idsIssuePublic: [Number(number)] }), byTitle$]).pipe(
                  map(([byNumber, byTitle]) => {
                      const ids = new Set(byNumber.map(issue => issue.idIssue));
                      return [...byNumber, ...byTitle.filter(issue => !ids.has(issue.idIssue))];
                  })
              )
            : byTitle$;
        return found$.pipe(
            map(issues =>
                issues.filter(issue => issue.idIssuePublic !== this.issue().idIssuePublic)
            ),
            catchError(() => of([]))
        );
    }
}
