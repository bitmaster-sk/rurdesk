import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    OnInit,
    inject,
    input,
    signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormControl, FormGroup } from '@angular/forms';
import { Observable, merge, of } from 'rxjs';
import { debounceTime, distinctUntilChanged, switchMap } from 'rxjs/operators';
import { User } from 'src/app/auth/model/user.model';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { ProjectStore } from 'src/app/project/project.store';
import { IssueSeverity } from 'src/app/severity/model/issue-severity.model';
import { SeverityStore } from 'src/app/severity/store/severity.store';
import { IssueType } from 'src/app/issue-type/model/issue-type.model';
import { IssueTypeStore } from 'src/app/issue-type/store/issue-type.store';
import { IssueState } from 'src/app/state/model/issue-state.model';
import { StateStore } from 'src/app/state/store/state.store';
import { Tag } from 'src/app/tag/model/tag.model';
import { TagStore } from 'src/app/tag/store/tag.store';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import {
    UiDateRangePreset,
    UiDateRangeValue
} from 'src/app/ui/components/date-range-select/date-range-select.component';
import { IssuesFilterParams } from './issue-filter.entity';
import { IssueFilterStore } from './issue-filter.store';

interface IssueFilterForm {
    idsState: FormControl<number[] | null>;
    stateUnset: FormControl<boolean | null>;
    idsSeverity: FormControl<number[] | null>;
    severityUnset: FormControl<boolean | null>;
    idsIssueType: FormControl<number[] | null>;
    issueTypeUnset: FormControl<boolean | null>;
    idsAssignedTo: FormControl<number[] | null>;
    assignedToUnset: FormControl<boolean | null>;
    idsTag: FormControl<number[] | null>;
    tagUnset: FormControl<boolean | null>;
    createAt: FormControl<UiDateRangeValue | null>;
    updateAt: FormControl<UiDateRangeValue | null>;
    title: FormControl<string | null>;
}

@Component({
    selector: 'app-filter',
    templateUrl: './filter.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class FilterComponent implements OnInit {
    /** One field per row, for a narrow panel. */
    public readonly isStacked = input(false);

    private readonly fb = inject(FormBuilder);
    private readonly severityStore = inject(SeverityStore);
    private readonly issueTypeStore = inject(IssueTypeStore);
    private readonly stateStore = inject(StateStore);
    private readonly tagStore = inject(TagStore);
    private readonly projectMemberStore = inject(ProjectMemberStore);
    private readonly issueFilterStore = inject(IssueFilterStore);
    private readonly projectStore = inject(ProjectStore);
    private readonly destroyRef = inject(DestroyRef);
    private readonly i18n = inject(I18nService);

    public readonly severities$: Observable<IssueSeverity[]> = this.projectStore.project$.pipe(
        switchMap(project => this.severityStore.severitiesByProject$(project.idProject))
    );

    public readonly issueTypes$: Observable<IssueType[]> = this.projectStore.project$.pipe(
        switchMap(project => this.issueTypeStore.issueTypesByProject$(project.idProject))
    );

    public readonly states$: Observable<IssueState[]> = this.projectStore.project$.pipe(
        switchMap(project => this.stateStore.statesByProject$(project.idProject))
    );

    public readonly tags$: Observable<Tag[]> = this.projectStore.project$.pipe(
        switchMap(project => this.tagStore.tagsByProject$(project.idProject))
    );

    public readonly users$: Observable<User[]> = this.projectMemberStore.users$;

    private knownTagIds: Set<number> | null = null;

    public form: FormGroup<IssueFilterForm> = this.fb.group<IssueFilterForm>({
        idsState: this.fb.control<number[] | null>(null),
        stateUnset: this.fb.control<boolean | null>(null),
        idsSeverity: this.fb.control<number[] | null>(null),
        severityUnset: this.fb.control<boolean | null>(null),
        idsIssueType: this.fb.control<number[] | null>(null),
        issueTypeUnset: this.fb.control<boolean | null>(null),
        idsAssignedTo: this.fb.control<number[] | null>(null),
        assignedToUnset: this.fb.control<boolean | null>(null),
        idsTag: this.fb.control<number[] | null>(null),
        tagUnset: this.fb.control<boolean | null>(null),
        createAt: this.fb.control<UiDateRangeValue | null>(null),
        updateAt: this.fb.control<UiDateRangeValue | null>(null),
        title: this.fb.control<string | null>(null)
    });

    /** Values ARE the API's duration grammar; 'Custom range' comes from the control. */
    private readonly datePresets: UiDateRangePreset[] = [
        { label: this.i18n.instant('FILTER.DATE.LAST_7_DAYS'), value: '7d' },
        { label: this.i18n.instant('FILTER.DATE.LAST_30_DAYS'), value: '30d' },
        { label: this.i18n.instant('FILTER.DATE.LAST_90_DAYS'), value: '90d' }
    ];

    // Reassigned from an async subscription under OnPush, so signals.
    protected readonly createAtPresets = signal<UiDateRangePreset[]>([...this.datePresets]);
    protected readonly updateAtPresets = signal<UiDateRangePreset[]>([...this.datePresets]);

    public get stateUnsetControl(): FormControl<boolean | null> {
        return this.form.controls.stateUnset;
    }

    public get severityUnsetControl(): FormControl<boolean | null> {
        return this.form.controls.severityUnset;
    }

    public get issueTypeUnsetControl(): FormControl<boolean | null> {
        return this.form.controls.issueTypeUnset;
    }

    public get assignedToUnsetControl(): FormControl<boolean | null> {
        return this.form.controls.assignedToUnset;
    }

    public get tagUnsetControl(): FormControl<boolean | null> {
        return this.form.controls.tagUnset;
    }

    public ngOnInit(): void {
        this.onFormChange();
        this.onFilterChange();
        this.onTagsChange();
    }

    private onTagsChange(): void {
        this.tags$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(tags => {
            this.knownTagIds = new Set(tags.map(tag => tag.idTag));
            this.dropDeletedTags();
        });
    }

    private dropDeletedTags(): void {
        const control = this.form.controls.idsTag;
        const idsTag = control.value ?? [];
        if (!this.knownTagIds || idsTag.length === 0) {
            return;
        }
        const kept = idsTag.filter(idTag => this.knownTagIds!.has(idTag));
        if (kept.length !== idsTag.length) {
            control.setValue(kept.length ? kept : null);
        }
    }

    private onFormChange(): void {
        const controls = this.form.controls;
        const title$ = controls.title.valueChanges.pipe(debounceTime(300));
        const rest$ = merge(
            controls.idsState.valueChanges,
            controls.stateUnset.valueChanges,
            controls.idsSeverity.valueChanges,
            controls.severityUnset.valueChanges,
            controls.idsIssueType.valueChanges,
            controls.issueTypeUnset.valueChanges,
            controls.idsAssignedTo.valueChanges,
            controls.assignedToUnset.valueChanges,
            controls.idsTag.valueChanges,
            controls.tagUnset.valueChanges,
            controls.createAt.valueChanges,
            controls.updateAt.valueChanges
        );

        merge(title$, rest$)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.applyFilter());
    }

    private applyFilter(): void {
        const values = this.form.getRawValue();
        const createAt = this.dateFilterFor(values.createAt);
        const updateAt = this.dateFilterFor(values.updateAt);
        // No idProject on purpose: the panel never edits it, and pushing its own copy
        // overwrote the store's with null whenever the panel mounted late.
        this.issueFilterStore.setFilter({
            title: values.title,
            idsSeverity: values.idsSeverity ?? undefined,
            severityUnset: values.severityUnset ?? undefined,
            idsIssueType: values.idsIssueType ?? undefined,
            issueTypeUnset: values.issueTypeUnset ?? undefined,
            idsState: values.idsState ?? undefined,
            stateUnset: values.stateUnset ?? undefined,
            idsAssignedTo: values.idsAssignedTo ?? undefined,
            assignedToUnset: values.assignedToUnset ?? undefined,
            idsTag: values.idsTag ?? undefined,
            tagUnset: values.tagUnset ?? undefined,
            createAtFrom: createAt.from,
            createAtTo: createAt.to,
            createAtWithin: createAt.within,
            updateAtFrom: updateAt.from,
            updateAtTo: updateAt.to,
            updateAtWithin: updateAt.within
        });
    }

    // The board and gantt create this panel on demand, by which time initialFilter$ usually
    // replays nothing (the store's latest emission is a plain setFilter/setSprint), so
    // without the current filter up front the panel would open blank while one is active.
    private onFilterChange(): void {
        merge(of(this.issueFilterStore.getFilter()), this.issueFilterStore.initialFilter$)
            // When the latest emission was initial, both sources carry the same object.
            .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
            .subscribe(issuesFilter => {
                if (issuesFilter) {
                    this.hydrate(issuesFilter);
                    this.dropDeletedTags();
                }
            });
    }

    /** `emitEvent: false` is what stops this looping back through valueChanges. */
    private hydrate(filter: IssuesFilterParams): void {
        this.createAtPresets.set(this.withPreset(this.datePresets, filter.createAtWithin));
        this.updateAtPresets.set(this.withPreset(this.datePresets, filter.updateAtWithin));
        this.form.patchValue(
            {
                title: filter.title,
                idsSeverity: filter.idsSeverity,
                severityUnset: filter.severityUnset,
                idsIssueType: filter.idsIssueType,
                issueTypeUnset: filter.issueTypeUnset,
                idsState: filter.idsState,
                stateUnset: filter.stateUnset,
                idsAssignedTo: filter.idsAssignedTo,
                assignedToUnset: filter.assignedToUnset,
                idsTag: filter.idsTag,
                tagUnset: filter.tagUnset,
                createAt: this.dateValueFor(filter, 'createAt'),
                updateAt: this.dateValueFor(filter, 'updateAt')
            },
            { emitEvent: false }
        );
    }

    /** Control value → filter params. */
    private dateFilterFor(value: UiDateRangeValue | null): {
        from: Date | null;
        to: Date | null;
        within: string | null;
    } {
        if (!value) {
            return { from: null, to: null, within: null };
        }
        if (value.preset) {
            return { from: null, to: null, within: value.preset };
        }
        return { from: value.from ?? null, to: value.to ?? null, within: null };
    }

    /** Filter params → control value. A window wins over absolute bounds. */
    private dateValueFor(
        filter: IssuesFilterParams,
        field: 'createAt' | 'updateAt'
    ): UiDateRangeValue | null {
        const within = field === 'createAt' ? filter.createAtWithin : filter.updateAtWithin;
        if (within) {
            return { preset: within };
        }
        const from = field === 'createAt' ? filter.createAtFrom : filter.updateAtFrom;
        const to = field === 'createAt' ? filter.createAtTo : filter.updateAtTo;
        return from || to ? { from: from ?? undefined, to: to ?? undefined } : null;
    }

    /** Adds a row for a value no preset lists (e.g. '1d8h6m' from a saved view or agent). */
    private withPreset(presets: UiDateRangePreset[], value?: string | null): UiDateRangePreset[] {
        if (!value || presets.some(preset => preset.value === value)) {
            return [...presets];
        }
        return [...presets, { label: value, value }];
    }
}
