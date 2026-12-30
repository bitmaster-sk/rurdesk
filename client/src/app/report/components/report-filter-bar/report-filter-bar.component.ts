import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import {
    UiDateRangeValue,
    UiOpenEndedLabel
} from 'src/app/ui/components/date-range-select/date-range-select.component';
import { ReportFilterConverter } from '../../converter/report-filter.converter';
import {
    ReportDefinition,
    ReportFilterValue,
    ReportFilterValues,
    ReportOptions,
    ReportValues
} from '../../model/report.model';

export interface ReportFilterChange {
    id: string;
    value: ReportFilterValue | null;
}

/** The most values the server takes for one filter. */
const MAX_VALUES = 100;

@Component({
    selector: 'app-report-filter-bar',
    templateUrl: './report-filter-bar.component.html',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReportFilterBarComponent {
    public readonly definition = input.required<ReportDefinition>();
    public readonly values = input.required<ReportFilterValues>();
    /** `null` until the offered values load. */
    public readonly options = input.required<ReportOptions | null>();
    public readonly haveOptionsFailed = input.required<boolean>();

    public readonly changed = output<ReportFilterChange>();
    public readonly optionsRetried = output<void>();

    private readonly i18n = inject(I18nService);
    private readonly translate = (key: string, params?: Record<string, unknown>): string =>
        this.i18n.instant(key, params);

    protected readonly openEndedLabel: UiOpenEndedLabel = (side, day) =>
        ReportFilterConverter.openEndedLabel(side, day, this.translate);

    protected readonly controls = computed(() =>
        this.definition().filters.map(filter => {
            const value = this.values()[filter.id] ?? null;
            const label = ReportFilterConverter.toLabel(filter, this.translate);
            const base = { id: filter.id, label };
            if (filter.control === 'dateRange') {
                return {
                    ...base,
                    isPeriod: true as const,
                    presets: ReportFilterConverter.toPresets(filter, value, this.translate),
                    range: ReportFilterConverter.toRange(value)
                };
            }
            const choices = ReportFilterConverter.toOptions(
                this.definition(),
                filter,
                this.options() ?? {},
                value,
                this.translate
            );
            return {
                ...base,
                isPeriod: false as const,
                choices,
                isDisabled: !this.options()?.[filter.control],
                list: ReportFilterConverter.toList(value),
                canSelectAll: choices.length <= MAX_VALUES
            };
        })
    );

    protected onPeriod(id: string, range: UiDateRangeValue | null): void {
        this.changed.emit({ id, value: ReportFilterConverter.fromRange(range) });
    }

    protected onValues(id: string, value: ReportValues): void {
        this.changed.emit({ id, value });
    }
}
