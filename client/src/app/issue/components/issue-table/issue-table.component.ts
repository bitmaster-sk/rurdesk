import {
    AfterViewInit,
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    OnDestroy,
    OnInit,
    TemplateRef,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    viewChild,
    viewChildren
} from '@angular/core';
import { Router } from '@angular/router';
import { HotkeyService } from 'src/app/core/command/hotkey.service';
import { CommandPaletteService } from 'src/app/core/command/command-palette.service';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { Subject } from 'rxjs';
import { debounceTime, filter, first, map, switchMap } from 'rxjs/operators';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { AclStore } from 'src/app/project/store/acl.store';
import { IssueTableFilter } from '../../util/issue-table-filter';
import { SavedViewApplyService } from '../../service/saved-view-apply.service';
import {
    IssuePhoneListComponent,
    IssueQuickActionsRequest
} from './components/issue-phone-list/issue-phone-list.component';
import { ISSUE_SORT_FIELDS } from './components/issue-sort-panel/issue-sort-panel.component';

import { Project } from 'src/app/project/model/project.model';
import { ProjectStore } from 'src/app/project/project.store';
import { IssueState } from 'src/app/state/model/issue-state.model';
import { StateStore } from 'src/app/state/store/state.store';
import { SavedViewConfigConverter } from 'src/app/project/model/saved-view.converter';
import { SavedViewStore } from 'src/app/project/store/saved-view.store';
import { IssueFilterStore } from '../filter/issue-filter.store';
import { IssueToolbarService } from '../../issue-toolbar.service';
import { IssueRelationRow } from './entity/issue-table-row.entity';
import { IssueTableService } from './service/issue-table.service';
import { UiTableSortEvent } from 'src/app/ui/components/table/table-sort.directive';
import { Issue } from '../../model/issue.model';
import { RelationDropEvent } from './components/issue-table-drop-zone/issue-table-drop-zone.component';
import { IssueRelationType } from '../../constants/issue-relation-type.enum';
import { IssueRelationSubType } from '../../constants/issue-relation-subtype.enum';
import { IssueQuickActionsComponent } from '../issue-quick-actions/issue-quick-actions.component';
import { IssueListStateStore } from '../../store/issue-list-state.store';
import { IssueListPosition } from '../../entity/issue-list-position.entity';
import { IssueViewMode } from '../../constants/issue-view-modes.enum';
import { IssueLastViewStorage } from '../../util/issue-last-view.storage';
import { IssueSelectionStore, SelectionResult } from '../../store/issue-selection.store';
import { SelectionLimitToastService } from '../../service/selection-limit-toast.service';
import { SelectionClick } from '../../util/selection-click';
import { IssueCreateService } from '../../service/issue-create.service';
import {
    STORAGE_KEY_RELATION_MODE,
    STORAGE_KEY_RELATION_ASK_LAG
} from './constants/table-storage-keys';

const RELATIONS_DELAY_MS = 300;

@Component({
    selector: 'app-issue-table',
    templateUrl: './issue-table.component.html',
    styleUrls: ['./issue-table.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [IssueTableService, IssueSelectionStore],
    standalone: false
})
export class IssueTableComponent implements OnInit, AfterViewInit, OnDestroy {
    private readonly toolbarRef = viewChild.required<TemplateRef<unknown>>('toolbar');
    private readonly phoneToolbarRef = viewChild.required<TemplateRef<unknown>>('phoneToolbar');

    private readonly quickActionsRef =
        viewChild.required<IssueQuickActionsComponent>('quickActions');

    private readonly issueTableService = inject(IssueTableService);
    private readonly projectStore = inject(ProjectStore);
    private readonly stateStore = inject(StateStore);
    private readonly issueFilterStore = inject(IssueFilterStore);
    private readonly savedViewStore = inject(SavedViewStore);
    private readonly issueToolbarService = inject(IssueToolbarService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly router = inject(Router);
    private readonly hotkeys = inject(HotkeyService);
    private readonly commandPalette = inject(CommandPaletteService);
    private readonly noticeService = inject(NoticeService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly listState = inject(IssueListStateStore);
    private readonly injector = inject(Injector);
    private readonly limitToast = inject(SelectionLimitToastService);
    private readonly savedViewApply = inject(SavedViewApplyService);
    protected readonly selection = inject(IssueSelectionStore);
    protected readonly aclStore = inject(AclStore);
    protected readonly issueCreate = inject(IssueCreateService);
    protected readonly isPhone = inject(UiViewportService).isPhone;
    protected readonly project$ = this.projectStore.project$;

    private readonly isSelectMode = signal(false);
    protected readonly isSelecting = computed(
        () => this.isSelectMode() || this.selection.count() > 0
    );

    private readonly states = toSignal(
        this.projectStore.project$.pipe(
            switchMap(project => this.stateStore.statesByProject$(project.idProject))
        ),
        { initialValue: [] as IssueState[] }
    );

    private readonly filter = toSignal(this.issueFilterStore.actualFilter$, {
        initialValue: null
    });

    protected readonly activeFilterCount = computed(() => {
        const filter = this.filter();
        return filter ? IssueTableFilter.activeCount(filter, this.states()) : 0;
    });

    protected readonly sortDirectionKey = computed(() => {
        const field = ISSUE_SORT_FIELDS.find(candidate => candidate.column === this.sortField());
        return field?.directionKeys[this.sortOrder() > 0 ? 0 : 1] ?? '';
    });

    protected readonly sortFieldKey = computed(
        () =>
            ISSUE_SORT_FIELDS.find(candidate => candidate.column === this.sortField())?.labelKey ??
            ''
    );

    public readonly bulkEditIssues = signal<readonly Issue[] | null>(null);

    private readonly tableScrollRef = viewChild<ElementRef<HTMLElement>>('tableScroll');

    private readonly phoneListRef = viewChild(IssuePhoneListComponent);

    private readonly scrollElement = (): HTMLElement | undefined =>
        this.isPhone()
            ? this.phoneListRef()?.scrollElement()
            : this.tableScrollRef()?.nativeElement;

    private pendingScroll: { top: number; left: number } | null = null;

    private readonly readPosition = (): IssueListPosition => {
        const scrollEl = this.scrollElement();
        return {
            loadedCount: this.rows().length,
            scrollTop: scrollEl?.scrollTop ?? 0,
            scrollLeft: scrollEl?.scrollLeft ?? 0
        };
    };

    /**
     * Keyboard row highlight (list `j`/`k`/↑↓ via HotkeyService), tracked by the
     * task's stable public id — NOT by position. `highlightedIndex` is derived, so
     * when the row list is replaced (edit/refresh/re-order) the highlight follows
     * the same task rather than pointing at whatever now sits at the old index.
     */
    public readonly highlightedId = signal<number | null>(null);

    public readonly highlightedIndex = computed(() => {
        const idIssuePublic = this.highlightedId();
        if (idIssuePublic === null) return null;
        const index = this.rows().findIndex(row => row.issue.idIssuePublic === idIssuePublic);
        return index === -1 ? null : index;
    });

    public readonly highlightedIssue = computed<Issue | null>(() => {
        const index = this.highlightedIndex();
        return index === null ? null : (this.rows()[index]?.issue ?? null);
    });

    private readonly rowRefs = viewChildren<ElementRef<HTMLTableRowElement>>('rowRef');

    // Default: newest issue first, by id (stable — editing a field never re-orders
    // the row, unlike updateAt which bumped the edited row to the top).
    protected readonly sortField = signal<string>('idIssue');
    protected readonly sortOrder = signal<1 | -1>(-1);

    public readonly defaultSortColumn = 'idIssue';

    public readonly defaultSortOrder = -1;

    // Keep the command palette's `>` action target in sync with the highlighted
    // task — reacts to both keyboard navigation and the highlighted row's data
    // changing under a refresh (so actions always target current issue data).
    private readonly syncPaletteContext = effect(() => {
        this.commandPalette.setContext({
            idProject: this.idProject ?? null,
            issue: this.highlightedIssue()
        });
    });

    public showFilter = toSignal(this.issueFilterStore.showFilter$, {
        initialValue: false
    });

    // Relation mode preferences — persisted to localStorage
    public isRelationMode = signal(localStorage.getItem(STORAGE_KEY_RELATION_MODE) === 'true');

    public isAskLag = signal(localStorage.getItem(STORAGE_KEY_RELATION_ASK_LAG) !== 'false');

    public colCount = computed(() => (this.isRelationMode() ? 10 : 8));

    public readonly rows = this.issueTableService.rows;

    public readonly total = this.issueTableService.total;

    public readonly isLoading = this.issueTableService.isLoading;

    public readonly hasLoaded = this.issueTableService.hasLoaded;

    private readonly loadedIssues = computed(() => this.rows().map(row => row.issue));

    private readonly syncSelection = effect(() => this.selection.refresh(this.loadedIssues()));

    // Drag state
    public isDragging = signal(false);

    public draggingFromIssue = signal<Issue | null>(null);

    public idIssueDragOver = signal<number | null>(null);

    // Expanded relation rows keyed by idIssuePublic
    public idsExtendedIssue = signal<Set<number>>(new Set());

    // Rows whose relations have already been lazily fetched (avoids refetching on re-expand).
    private readonly relationsLoaded = new Set<number>();

    private readonly relationsChanged$ = new Subject<void>();

    // Lag dialog
    public showLagDialog = signal(false);

    public lagMinutes = signal<number | null>(null);

    public idProject: number | null = null;

    private dragLeaveTimer: ReturnType<typeof setTimeout> | null = null;

    // dragenter always fires before dragleave on the source element. When we enter
    // a valid target, we set this so the immediately-following dragleave on the
    // source row doesn't start the clear-timer (the expansion row hasn't rendered yet).
    private suppressNextDragLeave = false;

    private pendingRelation: {
        from: Issue;
        to: Issue;
        relationType: IssueRelationType;
        subType: IssueRelationSubType | null;
    } | null = null;

    public ngAfterViewInit(): void {
        this.issueToolbarService.register(this.toolbarRef(), this.phoneToolbarRef());
    }

    private readonly restoreScrollOnLoad = effect(() => {
        if (!this.hasLoaded() || this.isLoading()) return;
        const scroll = this.pendingScroll;
        this.pendingScroll = null;
        if (!scroll || this.rows().length === 0) return;
        afterNextRender(
            () => {
                const scrollEl = this.scrollElement();
                if (!scrollEl) return;
                scrollEl.scrollTop = scroll.top;
                scrollEl.scrollLeft = scroll.left;
            },
            { injector: this.injector }
        );
    });

    public ngOnInit(): void {
        this.restorePosition();
        this.listState.registerPosition(this.readPosition);
        this.setInitialFilter();
        this.onSavedViewResetSignal();
        this.issueFilterStore.actualFilter$
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(filter => {
                this.selection.clearOnScopeChange(filter);
                this.sortField.set(filter.orderColumn);
                this.sortOrder.set(filter.orderDirection === 'asc' ? 1 : -1);
            });
        this.projectStore.project$.pipe(first()).subscribe(p => {
            this.idProject = p.idProject;
            IssueLastViewStorage.save(p.idProject, IssueViewMode.TABLE);
        });
        // Wire list-mode j/k/↑↓ (gated + dispatched by HotkeyService) to row highlight.
        this.hotkeys.registerListHandler({ move: delta => this.moveHighlight(delta) });
        this.hotkeys.registerSelectionHandler({
            extend: delta => this.extendSelection(delta),
            toggle: () => this.toggleHighlighted(),
            toggleAll: () => this.notifyLimit(this.selection.toggleAll(this.loadedIssues())),
            edit: () => this.openBulkEdit(),
            clear: () => this.clearSelection()
        });
        // Palette actions (set state/severity, assign, clone) push the saved task onto the notice
        // stream — reflect those (and any live change) in the list. The changed row
        // pulses once so the update is visible without a toast.
        this.noticeService.issue$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(notice => {
            if (
                notice.action === NoticeAction.Delete &&
                notice.payload?.idProject === this.idProject
            ) {
                this.forgetDeleted(notice.payload.idIssuePublic);
            }
            this.markPulsed(notice.payload?.idIssuePublic);
            this.issueFilterStore.refresh();
            this.relationsChanged$.next();
        });
        this.noticeService.relation$
            .pipe(
                filter(notice => notice.payload.some(rel => rel.idProject === this.idProject)),
                debounceTime(RELATIONS_DELAY_MS),
                takeUntilDestroyed(this.destroyRef)
            )
            .subscribe(() => {
                this.issueFilterStore.refresh();
                this.reloadRelations();
            });
        this.relationsChanged$
            .pipe(debounceTime(RELATIONS_DELAY_MS), takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.reloadRelations());
    }

    // Rows that just changed (own edit or live update from a teammate) — they get
    // the shared one-shot pulse. Keyed by idIssuePublic; entries expire on a timer
    // (the window covers the async refresh, so the freshly rendered row still pulses).
    public readonly pulsedIds = signal<Set<number>>(new Set());
    private readonly pulseTimers = new Map<number, ReturnType<typeof setTimeout>>();

    private markPulsed(idIssuePublic: number | null | undefined): void {
        if (idIssuePublic == null) return;
        const alreadyPulsing = this.pulsedIds().has(idIssuePublic);
        this.pulsedIds.update(s => new Set(s).add(idIssuePublic));
        // The row is tracked by id, so a repeated update keeps the same element
        // and the `row--pulsed` class stays on — the CSS animation, already
        // finished, won't replay on its own. Restart it so rapid successive
        // updates each pulse instead of showing nothing until the window lapses.
        if (alreadyPulsing) this.restartRowPulse(idIssuePublic);

        const previous = this.pulseTimers.get(idIssuePublic);
        if (previous) clearTimeout(previous);
        this.pulseTimers.set(
            idIssuePublic,
            setTimeout(() => {
                this.pulsedIds.update(s => {
                    const next = new Set(s);
                    next.delete(idIssuePublic);
                    return next;
                });
                this.pulseTimers.delete(idIssuePublic);
            }, 2500)
        );
    }

    private restartRowPulse(idIssuePublic: number): void {
        const el = this.host.nativeElement.querySelector<HTMLElement>(
            `tbody tr[data-flip-id="${idIssuePublic}"]`
        );
        if (!el) return;
        // Clear → reflow → restore: the browser treats the restored animation as
        // a fresh run and replays it from the start. Reverting to '' falls back to
        // the class's animation (honouring prefers-reduced-motion, which sets none).
        el.style.animation = 'none';
        el.getBoundingClientRect();
        el.style.animation = '';
    }

    public ngOnDestroy(): void {
        this.listState.unregisterPosition(this.readPosition);
        this.pulseTimers.forEach(timer => clearTimeout(timer));
        this.pulseTimers.clear();
        this.issueToolbarService.clear();
        this.hotkeys.registerListHandler(null);
        this.hotkeys.registerSelectionHandler(null);
        // Stop palette `>` actions targeting a row that's no longer on screen.
        this.commandPalette.setContext({ idProject: this.idProject ?? null, issue: null });
    }

    private moveHighlight(delta: 1 | -1): void {
        const rows = this.rows();
        const count = rows.length;
        if (count === 0) return;
        const current = this.highlightedIndex();
        const next =
            current === null
                ? delta > 0
                    ? 0
                    : count - 1
                : Math.min(count - 1, Math.max(0, current + delta));
        // Track by stable id — the palette context follows via `syncPaletteContext`.
        this.highlightedId.set(rows[next]?.issue.idIssuePublic ?? null);
        // Focus the row so the browser scrolls it into view; Enter on it opens the issue.
        this.rowRefs()[next]?.nativeElement.focus();
    }

    // --- Selection ---

    public onRowClick(event: MouseEvent, issue: Issue): void {
        const mode = SelectionClick.modeOf(event);
        if (!mode) return;
        SelectionClick.clearTextSelection();
        this.highlightedId.set(issue.idIssuePublic);
        this.notifyLimit(
            mode === 'toggle'
                ? this.selection.toggle(issue)
                : this.selection.selectRange(issue, this.loadedIssues())
        );
    }

    public onRowMouseDown(event: MouseEvent): void {
        if (event.shiftKey && SelectionClick.modeOf(event)) event.preventDefault();
    }

    public openBulkEdit(): boolean {
        if (this.selection.count() === 0 || this.idProject === null) return false;
        this.bulkEditIssues.set(this.selection.selected());
        return true;
    }

    public onBulkEditClosed(): void {
        this.bulkEditIssues.set(null);
    }

    public onBulkEditApplied(updated: Issue[]): void {
        this.bulkEditIssues.set(null);
        this.selection.clear();
        this.isSelectMode.set(false);
        updated.forEach(issue => this.markPulsed(issue.idIssuePublic));
        this.issueFilterStore.refresh();
    }

    private forgetDeleted(idIssuePublic: number): void {
        this.selection.remove(idIssuePublic);
        this.relationsLoaded.delete(idIssuePublic);
        this.idsExtendedIssue.update(
            ids => new Set([...ids].filter(idExtended => idExtended !== idIssuePublic))
        );
        this.bulkEditIssues.update(issues => {
            const left = issues?.filter(issue => issue.idIssuePublic !== idIssuePublic) ?? [];
            return left.length > 0 ? left : null;
        });
    }

    private clearSelection(): boolean {
        if (this.selection.count() === 0 && !this.isSelectMode()) return false;
        this.selection.clear();
        this.isSelectMode.set(false);
        return true;
    }

    // --- Phone ---

    protected onEnterSelectMode(): void {
        this.isSelectMode.set(true);
    }

    protected onExitSelectMode(): void {
        this.clearSelection();
    }

    protected readonly isAllSelected = computed(() => {
        const loaded = this.loadedIssues();
        return (
            loaded.length > 0 &&
            loaded.every(issue => this.selection.isSelected(issue.idIssuePublic))
        );
    });

    protected onSelectAll(): void {
        this.notifyLimit(this.selection.toggleAll(this.loadedIssues()));
    }

    protected onToggleSelected(issue: Issue): void {
        this.notifyLimit(this.selection.toggle(issue));
    }

    protected onHold(issue: Issue): void {
        this.isSelectMode.set(true);
        this.onToggleSelected(issue);
    }

    protected onPhoneQuickActions(request: IssueQuickActionsRequest): void {
        this.quickActionsRef().show(request.event, request.issue, {
            showReschedule: !request.issue.isSummary
        });
    }

    protected onResetFilter(): void {
        if (this.savedViewStore.idAppliedView() !== null) {
            this.savedViewStore.clearApplied();
            this.savedViewApply.markUrl(null);
        }
        this.savedViewStore.sendFilterResetSignal();
    }

    private toggleHighlighted(): void {
        const issue = this.highlightedIssue();
        if (issue) this.notifyLimit(this.selection.toggle(issue));
    }

    private extendSelection(delta: 1 | -1): void {
        const from = this.highlightedId();
        this.moveHighlight(delta);
        const target = this.highlightedIssue();
        if (!target) return;
        this.notifyLimit(this.selection.extendTo(target, this.loadedIssues(), from));
    }

    private notifyLimit(result: SelectionResult): void {
        this.limitToast.notify(result);
    }

    public onOpenHighlighted(issue: Issue): void {
        void this.router.navigate(['/project', issue.idProject, 'issue', issue.idIssuePublic]);
    }

    public onLazyLoad(evt: UiTableSortEvent): void {
        this.issueFilterStore.setOrder({
            orderColumn: evt.sortField,
            orderDirection: evt.sortOrder > 0 ? 'asc' : 'desc'
        });
    }

    // --- Context menu ---

    public onContextMenu(event: MouseEvent, issue: Issue): void {
        event.preventDefault();
        this.quickActionsRef().show(event, issue, { showReschedule: !issue.isSummary });
    }

    // --- Filter ---

    public onToggleFilter(): void {
        this.issueFilterStore.toggleShowFilter();
    }

    // --- Relation mode ---

    public onRelationModeChange(value: boolean): void {
        this.isRelationMode.set(value);
        localStorage.setItem(STORAGE_KEY_RELATION_MODE, String(value));
        if (!value) this.idsExtendedIssue.set(new Set());
    }

    public onAskLagChange(value: boolean): void {
        this.isAskLag.set(value);
        localStorage.setItem(STORAGE_KEY_RELATION_ASK_LAG, String(value));
    }

    // --- Row expansion ---

    public isRelationsExpanded(idIssuePublic: number): boolean {
        return this.idsExtendedIssue().has(idIssuePublic);
    }

    public onToggleRelations(idIssuePublic: number): void {
        const willExpand = !this.idsExtendedIssue().has(idIssuePublic);
        this.idsExtendedIssue.update(s => {
            const next = new Set(s);
            if (next.has(idIssuePublic)) next.delete(idIssuePublic);
            else next.add(idIssuePublic);
            return next;
        });
        if (willExpand && this.idProject !== null && !this.relationsLoaded.has(idIssuePublic)) {
            this.relationsLoaded.add(idIssuePublic);
            this.issueTableService.loadRelationsFor(this.idProject, idIssuePublic);
        }
    }

    private reloadRelations(): void {
        const { idProject } = this;
        if (idProject === null) return;
        this.relationsLoaded.clear();
        for (const idIssuePublic of this.idsExtendedIssue()) {
            this.relationsLoaded.add(idIssuePublic);
            this.issueTableService.loadRelationsFor(idProject, idIssuePublic);
        }
    }

    public canLoadMore(): boolean {
        return this.issueTableService.canLoadMore();
    }

    public onLoadMore(): void {
        this.issueTableService.loadMore();
    }

    // --- Drag ---

    public onDragStart(event: DragEvent, issue: Issue): void {
        this.isDragging.set(true);
        this.draggingFromIssue.set(issue);
        event.dataTransfer?.setData('text/plain', String(issue.idIssuePublic));
    }

    public onDragEnter(event: DragEvent, issue: Issue): void {
        if (!this.isDragging() || !this.draggingFromIssue()) return;
        if (issue.idIssuePublic === this.draggingFromIssue()!.idIssuePublic) return;
        event.preventDefault();
        this.clearDragLeaveTimer();
        this.suppressNextDragLeave = true;
        this.idIssueDragOver.set(issue.idIssuePublic);
    }

    public onDragLeave(event: DragEvent): void {
        if (this.suppressNextDragLeave) {
            this.suppressNextDragLeave = false;
            return;
        }
        // If cursor moves into the drop-zone row the relatedTarget check
        // handles the target-body-TR → drop-zone-TR transition.
        const related = event.relatedTarget as Element | null;
        if (related?.closest('.drop-zone-row')) {
            return;
        }
        this.dragLeaveTimer = setTimeout(() => {
            this.idIssueDragOver.set(null);
            this.dragLeaveTimer = null;
        }, 80);
    }

    public onDragEnd(): void {
        this.isDragging.set(false);
        this.draggingFromIssue.set(null);
        this.idIssueDragOver.set(null);
        this.suppressNextDragLeave = false;
        this.clearDragLeaveTimer();
    }

    public clearDragLeaveTimer(): void {
        if (this.dragLeaveTimer !== null) {
            clearTimeout(this.dragLeaveTimer);
            this.dragLeaveTimer = null;
        }
    }

    public onDropZone(evt: RelationDropEvent): void {
        const fromIssue = this.draggingFromIssue();
        if (!fromIssue) return;
        this.onDragEnd();

        if (evt.relationType === IssueRelationType.Schedule && this.isAskLag()) {
            this.pendingRelation = {
                from: fromIssue,
                to: evt.toIssue,
                relationType: evt.relationType,
                subType: evt.subType
            };
            this.showLagDialog.set(true);
        } else {
            this.submitRelation(fromIssue, evt.toIssue, evt.relationType, evt.subType, null);
        }
    }

    // --- Lag dialog ---

    public onConfirmLag(): void {
        if (!this.pendingRelation) return;
        const { from, to, relationType, subType } = this.pendingRelation;
        this.submitRelation(from, to, relationType, subType, this.lagMinutes());
        this.closeLagDialog();
    }

    public onCancelLag(): void {
        this.closeLagDialog();
    }

    // --- Delete relation ---

    public onDeleteRelation(issue: Issue, rel: IssueRelationRow): void {
        const idProject = this.idProject;
        if (idProject === null) {
            return;
        }
        this.issueTableService
            .deleteRelation$(idProject, issue.idIssuePublic, rel.idIssueRelation)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe();
    }

    private onSavedViewResetSignal(): void {
        this.savedViewStore.filterResetSignal$
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.listState.forgetFilter();
                this.setInitialFilter();
            });
    }

    private restorePosition(): void {
        const position = this.listState.restorePosition();
        if (!position) return;
        this.issueTableService.restoreLoadedCount(position.loadedCount);
        this.pendingScroll = { top: position.scrollTop, left: position.scrollLeft };
    }

    private setInitialFilter(): void {
        this.projectStore.project$
            .pipe(
                first(),
                switchMap(project =>
                    this.stateStore.statesByProject$(project.idProject).pipe(
                        first(),
                        map(states => [project, states] as [Project, IssueState[]])
                    )
                )
            )
            .subscribe(([project, states]: [Project, IssueState[]]) => {
                // A staged view REPLACES the defaults: a field it omits is unfiltered.
                const pending = this.savedViewStore.consumePending(project.idProject);
                if (pending) {
                    this.issueFilterStore.setInitialFilter({
                        ...SavedViewConfigConverter.toFilter(pending.config),
                        idProject: project.idProject
                    });
                    return;
                }
                const restored = this.listState.restoreFilter();
                if (restored) {
                    this.issueFilterStore.setInitialFilter(restored);
                    return;
                }
                this.issueFilterStore.setInitialFilter({
                    idProject: project.idProject,
                    stateUnset: true,
                    idsState: states.filter(s => !s.final).map(s => s.idState),
                    idsSeverity: [],
                    severityUnset: true,
                    idsIssueType: [],
                    issueTypeUnset: true,
                    assignedToUnset: true,
                    idsAssignedTo: [],
                    orderColumn: this.defaultSortColumn,
                    orderDirection: this.defaultSortOrder > 0 ? 'asc' : 'desc',
                    createAtFrom: null,
                    createAtTo: null,
                    updateAtFrom: null,
                    updateAtTo: null
                });
            });
    }

    private submitRelation(
        from: Issue,
        to: Issue,
        relationType: IssueRelationType,
        subType: IssueRelationSubType | null,
        lagMinutes: number | null
    ): void {
        const idProject = this.idProject;
        if (idProject === null) {
            return;
        }
        this.issueTableService
            .insertRelation$(idProject, from, to, relationType, subType, lagMinutes)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({ error: () => {} });
    }

    private closeLagDialog(): void {
        this.showLagDialog.set(false);
        this.lagMinutes.set(null);
        this.pendingRelation = null;
    }
}
