import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { HttpErrorResponse } from '@angular/common/http';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, Subject, of } from 'rxjs';
import { finalize, take } from 'rxjs/operators';
import { AgentDialogueStore } from 'src/app/agent-dialogue/store/agent-dialogue.store';
import { ToastNotificationService } from 'src/app/core/toast-notification.service';
import { AclStore } from 'src/app/project/store/acl.store';
import { ChartPalette } from 'src/app/shared/components/chart/chart-palette';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { ApiError } from 'src/app/shared/model/api-error.model';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { v4 as uuidv4 } from 'uuid';
import { ReportActionsComponent } from '../../components/report-actions/report-actions.component';
import { ReportFilterChange } from '../../components/report-filter-bar/report-filter-bar.component';
import { ReportBlockFormConverter } from '../../converter/report-block-form.converter';
import { ReportDefinitionConverter } from '../../converter/report-definition.converter';
import { ReportFilterConverter } from '../../converter/report-filter.converter';
import { ReportViewContext, ReportViewConverter } from '../../converter/report-view.converter';
import { Report, ReportBlock, ReportDefinition, ReportFilter } from '../../model/report.model';
import { ReportAccessService } from '../../service/report-access.service';
import { ReportAgentStore } from '../../store/report-agent.store';
import { ReportSaveOutcome, ReportStore } from '../../store/report.store';

type Dialog =
    | { kind: 'block'; block: ReportBlock; isNew: boolean }
    | { kind: 'filters' }
    | { kind: 'conflict'; isGone: boolean }
    | { kind: 'copy' };

@Component({
    selector: 'app-report',
    templateUrl: './report.page.html',
    styleUrl: './report.page.scss',
    host: {
        'class': 'block h-full overflow-y-auto',
        '(window:beforeunload)': 'onBeforeUnload($event)'
    },
    hostDirectives: [CdkScrollable],
    providers: [ReportStore, AgentDialogueStore, ReportAgentStore],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReportPage {
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly i18n = inject(I18nService);
    private readonly toast = inject(ToastNotificationService);
    private readonly access = inject(ReportAccessService);
    private readonly isPhone = inject(UiViewportService).isPhone;
    private readonly actions = viewChild(ReportActionsComponent);
    protected readonly acl = inject(AclStore);
    protected readonly store = inject(ReportStore);
    protected readonly agent = inject(ReportAgentStore);

    protected readonly idProject = signal(0);
    protected readonly isSavingFilters = signal(false);
    protected readonly dialog = signal<Dialog | null>(null);
    protected readonly isLeaveOpen = signal(false);

    /** The address asks to open the report for changes. */
    private readonly isEditWanted = signal(false);
    /** The address asks to open the panel of the agent. */
    private readonly isAgentWanted = signal(false);
    private leaveDecision: Subject<boolean> | null = null;

    private readonly context: ReportViewContext = {
        colors: ChartPalette.read(),
        translate: (key, params) => this.i18n.instant(key, params)
    };

    protected readonly canEdit = computed(() => {
        const report = this.store.report();
        return !!report && this.access.canManage(report);
    });
    /** Another change of the report is on its way to the server. */
    protected readonly isWriting = computed(
        () => this.isSavingFilters() || !!this.actions()?.isBusy()
    );
    /** The content cannot be changed now. */
    protected readonly isFrozen = computed(() => this.store.isSaving() || this.store.isLocked());
    protected readonly canDrag = computed(
        () => this.store.isEditing() && !this.isFrozen() && !this.isPhone()
    );
    protected readonly isFull = computed(() => {
        const limit = this.store.catalog()?.limits.blocks ?? 0;
        return (this.store.definition()?.blocks.length ?? 0) >= limit;
    });
    /** Leaving now would lose work. */
    private readonly isUnsaved = computed(
        () =>
            this.store.isChanged() ||
            this.dialog()?.kind === 'block' ||
            this.dialog()?.kind === 'filters'
    );

    protected readonly values = computed(() => {
        const definition = this.store.definition();
        return definition ? ReportFilterConverter.toValues(definition, this.store.chosen()) : {};
    });

    protected readonly blocks = computed(() => {
        const definition = this.store.definition();
        const data = this.store.data();
        if (!definition || (!data && !this.store.isEditing())) {
            return null;
        }
        const results = new Map(data?.results.map(result => [result.id, result]));
        return definition.blocks.map(block => {
            const result = results.get(block.id);
            return result
                ? ReportViewConverter.toView(block, result, this.context)
                : ReportViewConverter.toPending(block, this.store.isLoading(), this.context);
        });
    });

    protected readonly summary = computed(() => {
        const definition = this.store.definition();
        return definition
            ? ReportFilterConverter.toSummary(
                  definition,
                  this.store.options() ?? {},
                  this.store.chosen(),
                  this.context.translate
              )
            : [];
    });

    public constructor() {
        this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(params => {
            const idProject = Number(params.get('idProject'));
            this.idProject.set(idProject);
            this.dialog.set(null);
            this.isEditWanted.set(this.route.snapshot.queryParamMap.get('edit') === 'true');
            this.isAgentWanted.set(this.isAgentInAddress());
            this.agent.isOpen.set(false);
            this.store.load(
                idProject,
                Number(params.get('idReport')),
                this.route.snapshot.queryParamMap.get('filters')
            );
        });
        effect(() => {
            if (this.isEditWanted() && this.canEdit()) {
                untracked(() => this.onEdit());
            }
        });
        effect(() => {
            if (this.isAgentWanted() && this.canEdit()) {
                this.isAgentWanted.set(false);
                this.agent.isOpen.set(true);
            }
        });
        effect(() => {
            const isOpen = this.agent.isOpen();
            untracked(() => {
                if (!this.isAgentWanted() && isOpen !== this.isAgentInAddress()) {
                    this.writeAddress();
                }
            });
        });
        effect(() =>
            this.agent.isDialogOpen.set(
                this.dialog() !== null || this.isLeaveOpen() || this.isWriting()
            )
        );
        effect(() => {
            if (this.store.isEditing()) {
                untracked(() => this.writeAddress());
            }
        });
    }

    /** Asks before unsaved changes are lost; `true` lets the user go. */
    public confirmLeave$(): Observable<boolean> {
        if (!this.isUnsaved()) {
            return of(true);
        }
        this.leaveDecision?.next(false);
        this.leaveDecision = new Subject<boolean>();
        this.isLeaveOpen.set(true);
        return this.leaveDecision.pipe(take(1));
    }

    protected onLeaveDecided(isLeaving: boolean): void {
        this.isLeaveOpen.set(false);
        this.leaveDecision?.next(isLeaving);
        this.leaveDecision = null;
    }

    protected onBeforeUnload(event: BeforeUnloadEvent): void {
        if (this.isUnsaved()) {
            event.preventDefault();
        }
    }

    protected onEdit(): void {
        this.isEditWanted.set(false);
        this.store.startEdit();
    }

    protected onEditWithAgent(): void {
        this.agent.isOpen.set(true);
        this.onEdit();
    }

    protected onCancelEdit(): void {
        this.confirmLeave$().subscribe(isLeaving => {
            if (isLeaving) {
                this.store.cancelEdit();
                this.agent.settle();
                this.writeAddress();
            }
        });
    }

    protected onSaveEdit(): void {
        this.save(this.store.saveEdit$());
    }

    protected onOverwrite(): void {
        this.dialog.set(null);
        this.save(this.store.overwrite$());
    }

    protected onAddBlock(): void {
        const catalog = this.store.catalog();
        if (catalog) {
            const block = ReportBlockFormConverter.create(catalog, uuidv4());
            this.openBlock(block, true);
        }
    }

    protected onEditBlock(id: string): void {
        const block = this.store.definition()?.blocks.find(known => known.id === id);
        if (block) {
            this.openBlock(block, false);
        }
    }

    protected onBlockApplied(block: ReportBlock): void {
        this.edit(definition => ReportDefinitionConverter.withBlock(definition, block));
        this.onDialogClosed();
    }

    protected onFiltersApplied(filters: ReportFilter[]): void {
        this.edit(definition => ({ ...definition, filters }));
        this.onDialogClosed();
    }

    protected onDialogClosed(): void {
        this.dialog.set(null);
        this.store.resumeQuery();
    }

    protected onMoveBlock(from: number, to: number): void {
        this.edit(definition => ReportDefinitionConverter.moveBlock(definition, from, to));
    }

    protected onDrop({ previousIndex, currentIndex }: CdkDragDrop<unknown>): void {
        this.onMoveBlock(previousIndex, currentIndex);
    }

    protected onResizeBlock(id: string, w: number): void {
        this.edit(definition => ({
            ...definition,
            blocks: definition.blocks.map(block => (block.id === id ? { ...block, w } : block))
        }));
    }

    protected onDeleteBlock(id: string): void {
        this.edit(definition => ReportDefinitionConverter.withoutBlock(definition, id));
    }

    protected onCopied({ idReport, definition }: Report): void {
        const filters = ReportFilterConverter.toParam(definition, this.store.chosen());
        this.dialog.set(null);
        this.onLeaveDecided(false);
        this.store.discardEdit();
        this.agent.settle();
        void this.router.navigate(['/project', this.idProject(), 'report', idReport], {
            queryParams: { filters }
        });
    }

    protected onFilter({ id, value }: ReportFilterChange): void {
        this.store.setFilter(id, value);
        this.writeAddress();
    }

    protected onReset(): void {
        this.store.resetFilters();
        this.writeAddress();
    }

    protected onSaveFilters(): void {
        if (this.isSavingFilters()) {
            return;
        }
        this.isSavingFilters.set(true);
        this.store
            .saveFilters$()
            .pipe(finalize(() => this.isSavingFilters.set(false)))
            .subscribe({
                next: () => {
                    this.writeAddress();
                    this.toast.showSuccess('REPORT.FILTERS_SAVED');
                },
                error: (error: HttpErrorResponse) => {
                    this.writeAddress();
                    this.toast.showError(ApiError.translateKeyOf(error) ?? 'error.internal');
                }
            });
    }

    protected onChanged(report: Report): void {
        this.store.setReport(report);
        this.writeAddress();
    }

    protected onLeft(): void {
        void this.router.navigate(['/project', this.idProject(), 'report']);
    }

    private edit(change: (definition: ReportDefinition) => ReportDefinition): void {
        const definition = this.store.definition();
        if (definition) {
            this.store.edit(change(definition));
        }
    }

    /** The preview in the dialog and the page would wait for each other. */
    private openBlock(block: ReportBlock, isNew: boolean): void {
        this.store.pauseQuery();
        this.dialog.set({ kind: 'block', block, isNew });
    }

    private save(request$: Observable<ReportSaveOutcome>): void {
        request$.subscribe({
            next: outcome => {
                if (outcome !== 'saved') {
                    this.dialog.set({ kind: 'conflict', isGone: outcome === 'gone' });
                    return;
                }
                this.agent.settle();
                // A change of the address would cancel the navigation that waits for the answer.
                if (this.leaveDecision) {
                    this.onLeaveDecided(true);
                } else {
                    this.writeAddress();
                }
                this.toast.showSuccess('REPORT.EDIT.SAVED');
            },
            error: (error: HttpErrorResponse) =>
                this.toast.showError(ApiError.translateKeyOf(error) ?? 'error.internal')
        });
    }

    private isAgentInAddress(): boolean {
        return this.route.snapshot.queryParamMap.get('ai') === 'true';
    }

    /** Keeps the filters, the edit and the panel of the agent in the address. */
    private writeAddress(): void {
        const definition = this.store.definition();
        if (!definition) {
            return;
        }
        const filters = ReportFilterConverter.toParam(definition, this.store.chosen());
        const edit = this.store.isEditing() ? true : null;
        const ai = this.agent.isOpen() || this.isAgentWanted() ? true : null;
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { filters, edit, ai },
            queryParamsHandling: 'merge',
            replaceUrl: true
        });
    }
}
