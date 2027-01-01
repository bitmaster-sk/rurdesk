import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    OnDestroy,
    OnInit,
    output,
    signal
} from '@angular/core';
import { FormBuilder, FormControl, FormGroup } from '@angular/forms';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { IssueState } from 'src/app/state/model/issue-state.model';

interface ProjectStateForm {
    idStateDefault: FormControl<number | null>;
}
import { Project } from 'src/app/project/model/project.model';
import { WindowService } from 'src/app/shared/window/window.service';
import { StateApi } from '../../api/state.api.service';
import { StateUsage } from '../../model/state-usage.model';
import { Subscription } from 'rxjs';
import { filter, map } from 'rxjs/operators';
import { StateStore } from '../../store/state.store';
import { CdkDragDrop, CdkDragEnd, moveItemInArray } from '@angular/cdk/drag-drop';
import { StateFormWindowComponent } from '../state-form-window/state-form-window.component';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { UiSaveState } from 'src/app/ui/components/save-status/save-status-chip.component';
import {
    DeleteMigrationOption,
    DeleteMigrationUsageItem
} from 'src/app/shared/components/delete-migration-dialog/delete-migration-option.model';

@Component({
    selector: 'app-project-state',
    templateUrl: './project-state.component.html',
    providers: [WindowService],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProjectStateComponent implements OnInit, OnDestroy {
    private readonly i18n = inject(I18nService);
    private readonly fb = inject(FormBuilder);
    private readonly stateApi = inject(StateApi);
    private readonly sWindow = inject(WindowService);
    private readonly stateStore = inject(StateStore);
    protected readonly isPhone = inject(UiViewportService).isPhone;

    public readonly project = input.required<Project>();
    public readonly saveStatus = input<UiSaveState>(UiSaveState.Idle);
    public readonly save = output<Project>();
    public readonly defaultMigrated = output<Project>();

    protected readonly states = signal<IssueState[]>([]);
    private readonly isLoaded = signal(false);

    /** What the overview says about this section; `null` until it is known. */
    public readonly summary = computed(() =>
        this.isLoaded() ? String(this.states().length) : null
    );

    protected form!: FormGroup<ProjectStateForm>;

    private readonly subscription = new Subscription();

    public ngOnInit(): void {
        this.stateApi
            .load$()
            .pipe(map(states => states.filter(s => s.idProject === this.project().idProject)))
            .subscribe(states => {
                this.states.set(states);
                this.isLoaded.set(true);
            });

        this.form = this.fb.group({
            idStateDefault: this.fb.control<number | null>(this.project().idStateDefault ?? null)
        });

        this.subscription.add(
            this.form.valueChanges
                .pipe(filter(() => this.form.valid))
                .subscribe(() => this.onProjectSave())
        );
    }

    public ngOnDestroy(): void {
        this.subscription.unsubscribe();
    }

    protected onProjectSave(): void {
        const project: Project = {
            ...this.project(),
            idStateDefault: this.form.value.idStateDefault ?? null
        };
        this.save.emit(project);
    }

    public onNewState(): void {
        this.sWindow
            .open<IssueState | null>(StateFormWindowComponent, {
                header: this.i18n.instant('STATE.NEW'),
                data: { project: this.project() }
            })
            .onClose.subscribe(savedState => {
                if (!savedState) {
                    return;
                }
                this.states.update(states => [...states, savedState]);
                this.stateStore.load();
            });
    }

    protected onEditState(state: IssueState): void {
        this.sWindow
            .open<IssueState | null>(StateFormWindowComponent, {
                header: this.i18n.instant('STATE.EDIT'),
                data: { project: this.project(), state }
            })
            .onClose.subscribe(savedState => {
                if (!savedState) {
                    return;
                }
                this.onSavedState(state.idState, savedState);
            });
    }

    protected readonly isDeleteDialogVisible = signal(false);
    protected readonly isDeleting = signal(false);
    protected readonly deleteTarget = signal<IssueState | null>(null);
    protected readonly deleteUsage = signal<StateUsage | null>(null);

    protected readonly deleteOptions = computed<DeleteMigrationOption[]>(() => {
        const target = this.deleteTarget();
        return this.states()
            .filter(s => s.idState !== target?.idState)
            .map(s => ({ id: s.idState, label: s.name, color: this.stateAccentVar(s) }));
    });

    private stateAccentVar(state: IssueState): string {
        if (state.start) {
            return 'var(--ui-color-state-start)';
        }
        if (state.final) {
            return 'var(--ui-color-state-final)';
        }
        return 'var(--ui-color-state-in-progress)';
    }

    protected readonly hasDeleteUsage = computed(() => {
        const usage = this.deleteUsage();
        return !!usage && (usage.issues > 0 || usage.isProjectDefault || usage.agentPhases > 0);
    });

    protected readonly deleteUsageItems = computed<DeleteMigrationUsageItem[]>(() => {
        const usage = this.deleteUsage();
        if (!usage) {
            return [];
        }
        const parts: DeleteMigrationUsageItem[] = [];
        if (usage.issues === 1) {
            parts.push({ key: 'STATE.DELETE_USAGE.ONE' });
        } else if (usage.issues > 1) {
            parts.push({ key: 'STATE.DELETE_USAGE.MANY', params: { count: usage.issues } });
        }
        if (usage.isProjectDefault) {
            parts.push({ key: 'STATE.DELETE_USAGE.DEFAULT' });
        }
        if (usage.agentPhases === 1) {
            parts.push({ key: 'STATE.DELETE_USAGE.PHASES_ONE' });
        } else if (usage.agentPhases > 1) {
            parts.push({
                key: 'STATE.DELETE_USAGE.PHASES_MANY',
                params: { count: usage.agentPhases }
            });
        }
        return parts;
    });

    protected onDeleteState(state: IssueState): void {
        this.deleteTarget.set(state);
        this.deleteUsage.set(null);
        this.stateApi.usage$(this.project().idProject, state.idState).subscribe(usage => {
            this.deleteUsage.set(usage);
            this.isDeleteDialogVisible.set(true);
        });
    }

    protected onConfirmDelete(choice: { migrateTo: number | null }): void {
        const target = this.deleteTarget();
        if (!target) {
            return;
        }
        const intent = this.hasDeleteUsage() ? choice : undefined;
        this.isDeleting.set(true);
        this.stateApi.delete$(this.project().idProject, target.idState, intent).subscribe({
            next: () => {
                this.isDeleting.set(false);
                this.isDeleteDialogVisible.set(false);
                this.removeState(target);
                this.stateStore.load();
                this.migrateDefault(target.idState, choice.migrateTo);
            },
            error: () => this.isDeleting.set(false) // dialog stays open, toast comes from ErrorInterceptor
        });
    }

    protected onReorder(evt: CdkDragDrop<IssueState[]>): void {
        // CDK does NOT mutate the array — reorder a copy and set the signal first,
        // THEN read the moved item at its new index.
        const reordered = [...this.states()];
        moveItemInArray(reordered, evt.previousIndex, evt.currentIndex);
        this.states.set(reordered);
        const moved = reordered[evt.currentIndex];
        moved.orderRank = evt.currentIndex + 1;
        this.stateApi
            .update$(moved)
            .subscribe(savedState => this.onSavedState(moved.idState, savedState));
    }

    // Snapshot cell widths on pointerdown so the detached drag-preview <tr> keeps
    // table layout (CDK clones the row at drag-start, out of table context). Cleared
    // on both cdkDragEnded (drag case) AND pointerup (plain click never drags, so
    // cdkDragEnded won't fire — without this the widths would freeze the columns).
    protected onRowPointerDown(event: PointerEvent): void {
        this.setRowWidths(event.currentTarget as HTMLElement, true);
    }

    protected onRowPointerUp(event: PointerEvent): void {
        this.setRowWidths(event.currentTarget as HTMLElement, false);
    }

    protected onDragEnded(event: CdkDragEnd): void {
        this.setRowWidths(event.source.element.nativeElement, false);
    }

    private setRowWidths(row: HTMLElement, snapshot: boolean): void {
        for (const cell of Array.from(row.children)) {
            const el = cell as HTMLElement;
            el.style.width = snapshot ? `${el.offsetWidth}px` : '';
        }
    }

    protected checkboxIcon(accepted?: boolean): string {
        if (accepted === true) {
            return 'circle-check';
        } else if (accepted === false) {
            return 'circle-x';
        }
        return '';
    }

    /** Saving a state shared by projects gives the project its own copy with a new id. */
    private onSavedState(idOriginal: number, saved: IssueState): void {
        this.states.update(states => states.map(s => (s.idState === idOriginal ? saved : s)));
        this.stateStore.load();
        if (saved.idState !== idOriginal) {
            this.migrateDefault(idOriginal, saved.idState);
        }
    }

    /** Refreshes the local default, so a later save does not send the stale id back. */
    private migrateDefault(idOld: number, idNew: number | null): void {
        if (this.project().idStateDefault !== idOld) {
            return;
        }
        this.defaultMigrated.emit({ ...this.project(), idStateDefault: idNew });
        this.form.patchValue({ idStateDefault: idNew }, { emitEvent: false });
    }

    private removeState(state: IssueState): void {
        this.states.update(states => states.filter(s => s.idState !== state.idState));
    }
}
