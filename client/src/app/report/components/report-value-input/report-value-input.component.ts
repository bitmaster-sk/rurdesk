import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import {
    UiDateRangeValue,
    UiOpenEndedLabel
} from 'src/app/ui/components/date-range-select/date-range-select.component';
import { ReportFilterConverter } from '../../converter/report-filter.converter';
import {
    ReportFilterValue,
    ReportOptions,
    ReportOptionSource,
    ReportValueKind
} from '../../model/report.model';

/** The most values the server takes at once. */
const MAX_VALUES = 100;

/** Chooses the value of a condition or of a filter by its kind. */
@Component({
    selector: 'app-report-value-input',
    templateUrl: './report-value-input.component.html',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReportValueInputComponent {
    public readonly inputId = input.required<string>();
    public readonly kind = input.required<ReportValueKind>();
    /** Where the offered values come from; only names, people and projects need one. */
    public readonly source = input<ReportOptionSource>();
    public readonly value = input.required<unknown>();
    /** Whether "no value" can be chosen. */
    public readonly isNullable = input<boolean>(false);
    /** `null` until the offered values load. */
    public readonly options = input.required<ReportOptions | null>();
    public readonly placeholder = input<string>('');

    /** A cleared period is `null`. */
    public readonly changed = output<unknown>();

    private readonly i18n = inject(I18nService);
    private readonly translate = (key: string, params?: Record<string, unknown>): string =>
        this.i18n.instant(key, params);

    protected readonly openEndedLabel: UiOpenEndedLabel = (side, day) =>
        ReportFilterConverter.openEndedLabel(side, day, this.translate);

    protected readonly flags = [
        { value: true, label: this.translate('REPORT.VALUE.OPEN') },
        { value: false, label: this.translate('REPORT.VALUE.CLOSED') }
    ];

    protected readonly period = computed(() => {
        const value = this.value() as ReportFilterValue | null;
        return {
            range: ReportFilterConverter.toRange(value),
            presets: ReportFilterConverter.toPresets({}, value, this.translate)
        };
    });

    protected readonly list = computed(() => {
        const source = this.source();
        const value = this.value() as ReportFilterValue | null;
        const options = this.options() ?? {};
        const choices = source
            ? ReportFilterConverter.toChoices(
                  source,
                  this.isNullable(),
                  options,
                  value,
                  this.translate
              )
            : [];
        return {
            choices,
            value: ReportFilterConverter.toList(value),
            canSelectAll: choices.length <= MAX_VALUES,
            isDisabled: !source || !options[source]
        };
    });

    protected onPeriod(range: UiDateRangeValue | null): void {
        this.changed.emit(ReportFilterConverter.fromRange(range));
    }
}
