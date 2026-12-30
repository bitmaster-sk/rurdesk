import { format, isValid, parseISO } from 'date-fns';
import {
    UiDateRangePreset,
    UiDateRangeValue
} from 'src/app/ui/components/date-range-select/date-range-select.component';
import { UI_DATE_PATTERN, UiDate } from 'src/app/ui/util/ui-date';
import { ReportFilterChoice, ReportFilterSummary } from '../entity/report-filter-option.entity';
import {
    ReportDefinition,
    ReportFilter,
    ReportFilterValue,
    ReportFilterValues,
    ReportOptionControl,
    ReportOptionSource,
    ReportOptions,
    ReportPeriod
} from '../model/report.model';

type Translate = (key: string, params?: Record<string, unknown>) => string;

const PRESETS = ['7d', '30d', '90d'];
const DAY_FORMAT = 'yyyy-MM-dd';

export abstract class ReportFilterConverter {
    /** The value of every filter: the chosen one, otherwise the default. */
    public static toValues(
        { filters }: ReportDefinition,
        chosen: ReportFilterValues
    ): ReportFilterValues {
        return Object.fromEntries(
            filters.map(filter => [
                filter.id,
                filter.id in chosen ? chosen[filter.id] : (filter.default ?? null)
            ])
        );
    }

    /** The chosen values that differ from the defaults. */
    public static toChosen(
        { filters }: ReportDefinition,
        values: ReportFilterValues
    ): ReportFilterValues {
        return Object.fromEntries(
            filters
                .filter(
                    ({ id, default: fallback }) =>
                        id in values && !ReportFilterConverter.isSame(values[id], fallback ?? null)
                )
                .map(({ id }) => [id, values[id]])
        );
    }

    public static toParam(definition: ReportDefinition, values: ReportFilterValues): string | null {
        const chosen = ReportFilterConverter.toChosen(definition, values);
        return Object.keys(chosen).length > 0 ? JSON.stringify(chosen) : null;
    }

    /** Reads the address; the server judges the values themselves. */
    public static fromParam(definition: ReportDefinition, raw: string | null): ReportFilterValues {
        try {
            const values = JSON.parse(raw ?? '') as unknown;
            return typeof values === 'object' && values !== null && !Array.isArray(values)
                ? ReportFilterConverter.toChosen(definition, values as ReportFilterValues)
                : {};
        } catch {
            return {};
        }
    }

    /** The definition with the chosen values as its defaults. */
    public static withDefaults(
        definition: ReportDefinition,
        chosen: ReportFilterValues
    ): ReportDefinition {
        const values = ReportFilterConverter.toValues(definition, chosen);
        return {
            ...definition,
            filters: definition.filters.map(({ default: _, ...filter }) => {
                const value = values[filter.id];
                return value === null ? filter : { ...filter, default: value };
            })
        };
    }

    public static toLabel({ targets }: ReportFilter, translate: Translate): string {
        const names = Object.values(targets).map(field => translate(`REPORT.FIELD.${field}`));
        return [...new Set(names)].join(' / ');
    }

    /** What a filter offers, followed by chosen values that are no longer offered. */
    public static toOptions(
        definition: ReportDefinition,
        filter: ReportFilter,
        options: ReportOptions,
        value: ReportFilterValue | null,
        translate: Translate
    ): ReportFilterChoice[] {
        return ReportFilterConverter.toChoices(
            filter.control as ReportOptionControl,
            ReportFilterConverter.isNullable(definition, filter),
            options,
            value,
            translate
        );
    }

    /** What a source offers, followed by chosen values that are no longer offered. */
    public static toChoices(
        source: ReportOptionSource,
        isNullable: boolean,
        options: ReportOptions,
        value: ReportFilterValue | null,
        translate: Translate
    ): ReportFilterChoice[] {
        const offered = options[source] ?? [];
        const choices: ReportFilterChoice[] = offered.map(option => ({
            value: option.idUser ?? option.idProject ?? option.name,
            label: option.name,
            ...(option.color ? { color: option.color } : {})
        }));
        if (isNullable) {
            choices.push({ value: null, label: translate('REPORT.VALUE.NONE') });
        }
        const known = new Set(choices.map(choice => choice.value));
        const missing = ReportFilterConverter.toList(value).filter(item => !known.has(item));
        const nameOf = (item: string | number | null): string => {
            if (item === null) {
                return translate('REPORT.VALUE.NONE');
            }
            if (source !== 'users') {
                return String(item);
            }
            return options.users ? translate('REPORT.VALUE.UNKNOWN_USER') : `#${item}`;
        };
        return [...choices, ...missing.map(item => ({ value: item, label: nameOf(item) }))];
    }

    /** The usual windows, then the one of the report and the current one. */
    public static toPresets(
        filter: Pick<ReportFilter, 'default'>,
        value: ReportFilterValue | null,
        translate: Translate
    ): UiDateRangePreset[] {
        const windows = [filter.default, value]
            .map(period => ReportFilterConverter.toRange(period ?? null)?.preset)
            .filter(preset => preset !== undefined);
        return [...new Set([...PRESETS, ...windows])].map(preset => ({
            value: preset,
            label: ReportFilterConverter.windowLabel(preset, translate)
        }));
    }

    /** The value of the date control; a value it cannot show is `null`. */
    public static toRange(value: ReportFilterValue | null): UiDateRangeValue | null {
        const { from, to, within } = (value ?? {}) as ReportPeriod;
        if (typeof within === 'string') {
            return { preset: within };
        }
        const start = ReportFilterConverter.toDay(from);
        const end = ReportFilterConverter.toDay(to);
        return start || end
            ? { ...(start ? { from: start } : {}), ...(end ? { to: end } : {}) }
            : null;
    }

    public static fromRange(range: UiDateRangeValue | null): ReportPeriod | null {
        if (!range) {
            return null;
        }
        const { preset, from, to } = range;
        return preset
            ? { within: preset }
            : {
                  ...(from ? { from: format(from, DAY_FORMAT) } : {}),
                  ...(to ? { to: format(to, DAY_FORMAT) } : {})
              };
    }

    public static openEndedLabel(side: 'from' | 'to', day: string, translate: Translate): string {
        return translate(side === 'from' ? 'REPORT.FILTER.FROM' : 'REPORT.FILTER.UNTIL', { day });
    }

    /** The filters in words. */
    public static toSummary(
        definition: ReportDefinition,
        options: ReportOptions,
        chosen: ReportFilterValues,
        translate: Translate
    ): ReportFilterSummary[] {
        const values = ReportFilterConverter.toValues(definition, chosen);
        return definition.filters.map(filter => {
            const value = values[filter.id];
            const text =
                filter.control === 'dateRange'
                    ? ReportFilterConverter.periodText(value, translate)
                    : ReportFilterConverter.namesText(
                          ReportFilterConverter.toOptions(
                              definition,
                              filter,
                              options,
                              value,
                              translate
                          ),
                          value
                      );
            return {
                label: ReportFilterConverter.toLabel(filter, translate),
                text: text || translate('REPORT.FILTER.ANY')
            };
        });
    }

    /** The chosen values of a list control. */
    public static toList(value: ReportFilterValue | null): (string | number | null)[] {
        return Array.isArray(value) ? value : [];
    }

    private static namesText(
        choices: ReportFilterChoice[],
        value: ReportFilterValue | null
    ): string {
        const chosen = ReportFilterConverter.toList(value);
        return choices
            .filter(choice => chosen.includes(choice.value))
            .map(choice => choice.label)
            .join(', ');
    }

    private static periodText(value: ReportFilterValue | null, translate: Translate): string {
        const range = ReportFilterConverter.toRange(value);
        if (!range) {
            return '';
        }
        if (range.preset) {
            return ReportFilterConverter.windowLabel(range.preset, translate);
        }
        const [from, to] = [range.from, range.to].map(day =>
            day ? UiDate.format(day, UI_DATE_PATTERN) : ''
        );
        return from && to
            ? `${from} – ${to}`
            : ReportFilterConverter.openEndedLabel(from ? 'from' : 'to', from || to, translate);
    }

    private static windowLabel(within: string, translate: Translate): string {
        const count = /^([2-9]|\d{2,})d$/.exec(within)?.[1];
        return count
            ? translate('REPORT.FILTER.LAST_DAYS', { count })
            : translate('REPORT.FILTER.LAST', { period: within });
    }

    private static toDay(text: unknown): Date | null {
        const day = typeof text === 'string' ? parseISO(text) : null;
        return day && isValid(day) ? day : null;
    }

    /** People can be missing only where a task has no assignee. */
    public static isNullable({ blocks }: ReportDefinition, filter: ReportFilter): boolean {
        if (filter.control === 'projects') {
            return false;
        }
        return (
            filter.control !== 'users' ||
            Object.values(filter.targets).includes('assignee') ||
            blocks.some(block => block.filters?.[filter.id] === 'assignee')
        );
    }

    private static isSame(a: ReportFilterValue | null, b: ReportFilterValue | null): boolean {
        const normalize = (value: ReportFilterValue | null): string =>
            JSON.stringify(
                Array.isArray(value)
                    ? value.map(item => JSON.stringify(item)).sort()
                    : value && typeof value === 'object'
                      ? Object.entries(value).sort(([x], [y]) => x.localeCompare(y))
                      : value
            );
        return normalize(a) === normalize(b);
    }
}
