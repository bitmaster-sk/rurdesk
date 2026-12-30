import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    linkedSignal,
    output
} from '@angular/core';
import isEqual from 'lodash-es/isEqual';
import omit from 'lodash-es/omit';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';
import { v4 as uuidv4 } from 'uuid';
import { ReportFilterConverter } from '../../converter/report-filter.converter';
import {
    ReportCatalog,
    ReportCatalogControl,
    ReportDefinition,
    ReportEntity,
    ReportFilter,
    ReportOptions
} from '../../model/report.model';

/** The fields a new filter starts with; other controls have one field only. */
const FIRST_TARGETS: Partial<Record<string, ReportFilter['targets']>> = {
    dateRange: { issue: 'createdAt', track: 'startAt' },
    users: { issue: 'assignee', track: 'user' }
};

type FilterError = 'NO_TARGET' | 'DUPLICATE' | 'VALUES_INVALID';

/** Edits all filters of the report at once. */
@Component({
    selector: 'app-report-filters-dialog',
    templateUrl: './report-filters-dialog.component.html',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReportFiltersDialogComponent {
    /** The edited content of the report. */
    public readonly definition = input.required<ReportDefinition>();
    public readonly catalog = input.required<ReportCatalog>();
    public readonly options = input.required<ReportOptions | null>();
    public readonly haveOptionsFailed = input.required<boolean>();

    public readonly applied = output<ReportFilter[]>();
    public readonly closed = output<void>();
    public readonly optionsRetried = output<void>();

    private readonly i18n = inject(I18nService);
    private readonly translate = (key: string): string => this.i18n.instant(key);

    protected readonly filters = linkedSignal(() => this.definition().filters);

    protected readonly rows = computed(() =>
        this.filters().map(filter => {
            const control = this.controlOf(filter);
            return {
                filter,
                name: this.translate(`REPORT.CONTROL.${filter.control}`),
                kind: control?.kind,
                source: filter.control === 'dateRange' ? undefined : filter.control,
                isNullable: ReportFilterConverter.isNullable(this.definition(), filter),
                error: this.errorOf(filter),
                targets: this.catalog().entities.map(({ name }) => ({
                    entity: name,
                    field: filter.targets[name] ?? null,
                    choices: [
                        { value: null, label: this.translate('REPORT.FILTER_FORM.NOT_APPLIED') },
                        ...(control?.targets[name] ?? []).map(field => ({
                            value: field,
                            label: this.translate(`REPORT.FIELD.${field}`)
                        }))
                    ]
                }))
            };
        })
    );
    protected readonly isValid = computed(() => this.rows().every(({ error }) => error === null));
    protected readonly isFull = computed(
        () => this.filters().length >= this.catalog().limits.filters
    );

    protected readonly newFilters = computed<UiMenuItem[]>(() =>
        this.catalog()
            .controls.filter(({ kind }) => kind !== 'projects')
            .map(control => ({
                labelKey: `REPORT.CONTROL.${control.name}`,
                command: () => this.onAdd(control)
            }))
    );

    protected onTarget(id: string, entity: ReportEntity, field: string | null): void {
        this.update(id, filter => {
            const chosen = { ...filter.targets, [entity]: field ?? undefined };
            const targets = this.catalog()
                .entities.map(({ name }) => [name, chosen[name]] as const)
                .filter(([, target]) => !!target);
            return { ...filter, targets: Object.fromEntries(targets) };
        });
    }

    protected onDefault(id: string, value: unknown): void {
        const isEmpty = value === null || (Array.isArray(value) && value.length === 0);
        this.update(id, filter =>
            isEmpty ? omit(filter, 'default') : { ...filter, default: value }
        );
    }

    protected onMove(index: number, step: number): void {
        this.filters.update(filters => {
            const next = [...filters];
            next.splice(index + step, 0, ...next.splice(index, 1));
            return next;
        });
    }

    protected onDelete(id: string): void {
        this.filters.update(filters => filters.filter(filter => filter.id !== id));
    }

    protected onApply(): void {
        if (this.isValid()) {
            this.applied.emit(this.filters());
        }
    }

    private onAdd({ name, targets }: ReportCatalogControl): void {
        const first = FIRST_TARGETS[name] ?? {
            issue: targets.issue[0],
            track: targets.track[0]
        };
        this.filters.update(filters => [
            ...filters,
            { id: uuidv4(), control: name, targets: first }
        ]);
    }

    private update(id: string, change: (filter: ReportFilter) => ReportFilter): void {
        this.filters.update(filters =>
            filters.map(filter => (filter.id === id ? change(filter) : filter))
        );
    }

    private controlOf({ control }: ReportFilter): ReportCatalogControl | undefined {
        return this.catalog().controls.find(({ name }) => name === control);
    }

    /** A filter whose fields did not change keeps a name it already shared. */
    private errorOf(filter: ReportFilter): FilterError | null {
        if (Object.keys(filter.targets).length === 0) {
            return 'NO_TARGET';
        }
        const saved = this.definition().filters.find(({ id }) => id === filter.id);
        const label = ReportFilterConverter.toLabel(filter, this.translate);
        const hasTwin = this.filters().some(
            other =>
                other.id !== filter.id &&
                other.control === filter.control &&
                ReportFilterConverter.toLabel(other, this.translate) === label
        );
        if (hasTwin && !isEqual(saved?.targets, filter.targets)) {
            return 'DUPLICATE';
        }
        const count = ReportFilterConverter.toList(filter.default ?? null).length;
        return count > this.catalog().limits.values ? 'VALUES_INVALID' : null;
    }
}
