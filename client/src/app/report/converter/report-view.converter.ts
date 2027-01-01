import { parseISO } from 'date-fns';
import { ChartColors } from 'src/app/shared/components/chart/chart-palette';
import { DurationFormatter } from 'src/app/shared/duration/duration.formatter';
import { DurationConverter } from 'src/app/shared/duration/duration.converter';
import { UI_DATE_PATTERN, UiDate } from 'src/app/ui/util/ui-date';
import {
    ReportBlockBody,
    ReportBlockView,
    ReportChartBody,
    ReportSeries,
    ReportTableBody
} from '../entity/report-block-view.entity';
import {
    ReportBlock,
    ReportColumn,
    ReportKey,
    ReportResult,
    ReportRow
} from '../model/report.model';

export interface ReportViewContext {
    colors: ChartColors;
    translate: (key: string, params?: Record<string, unknown>) => string;
}

/** The rows as a grid of categories and series. */
interface Grid {
    categories: ReportKey[];
    /** Holds `null` when the block has one group only. */
    series: (ReportKey | null)[];
    values: (number | null)[][];
}

/** Work, in hours. */
const WORK_FIELDS = ['estimated', 'tracked'];
/** Time from one moment to another, in days. */
const CALENDAR_FIELDS = ['leadTime', 'cycleTime'];
const ERROR_CODES = ['TIMEOUT', 'BUDGET', 'TOO_MANY_BUCKETS', 'INTERNAL'];

export class ReportViewConverter {
    private readonly block: ReportBlock;
    private readonly result: ReportResult;
    private readonly context: ReportViewContext;

    private constructor(block: ReportBlock, result: ReportResult, context: ReportViewContext) {
        this.block = block;
        this.result = result;
        this.context = context;
    }

    public static toView(
        block: ReportBlock,
        result: ReportResult | undefined,
        context: ReportViewContext
    ): ReportBlockView {
        const view = ReportViewConverter.emptyView(block);
        if (block.type === 'text') {
            return ReportViewConverter.textView(block);
        }
        if (!result || result.status === 'error') {
            const code = result?.error?.code ?? '';
            const known = ERROR_CODES.includes(code) ? code : 'INTERNAL';
            const text = context.translate(`REPORT.BLOCK.ERROR.${known}`);
            return { ...view, body: { kind: 'error', text } };
        }
        const converter = new ReportViewConverter(block, result, context);
        return { ...view, body: converter.body(), notes: converter.notes() };
    }

    /** A block whose data have not come. */
    public static toPending(
        block: ReportBlock,
        isLoading: boolean,
        { translate }: ReportViewContext
    ): ReportBlockView {
        if (block.type === 'text') {
            return ReportViewConverter.textView(block);
        }
        return {
            ...ReportViewConverter.emptyView(block),
            body: isLoading
                ? { kind: 'loading' }
                : { kind: 'empty', text: translate('REPORT.BLOCK.NO_RESULT') }
        };
    }

    /** A value in the unit of its measure. */
    public static toText(value: number, measure: ReportColumn): string {
        const isCalendar = ReportViewConverter.isCalendar(measure);
        if (isCalendar || ReportViewConverter.isWork(measure)) {
            if (value > 0 && Math.round(value) < 60) {
                return `${Math.max(1, Math.round(value))}s`;
            }
            if (isCalendar) {
                return DurationFormatter.calendarToString(value);
            }
            const duration = DurationConverter.secondsToDuration(Math.round(value / 60) * 60);
            return DurationFormatter.durationToString(duration) || '0m';
        }
        const maximumFractionDigits = measure.op === 'count' ? 0 : 1;
        return value.toLocaleString('en-US', { maximumFractionDigits });
    }

    public static isWork({ field }: ReportColumn): boolean {
        return WORK_FIELDS.includes(field ?? '');
    }

    public static isCalendar({ field }: ReportColumn): boolean {
        return CALENDAR_FIELDS.includes(field ?? '');
    }

    private static emptyView(block: ReportBlock): Omit<ReportBlockView, 'body'> {
        return { id: block.id, title: block.title ?? '', width: block.w, notes: [] };
    }

    private static textView(block: ReportBlock): ReportBlockView {
        return {
            ...ReportViewConverter.emptyView(block),
            body: { kind: 'text', text: block.text ?? '' }
        };
    }

    private get measure(): ReportColumn {
        return this.result.columns[this.result.columns.length - 1];
    }

    private get groups(): ReportColumn[] {
        return this.result.columns.slice(0, -1);
    }

    /** Whether values of several groups add up to the value of their union. */
    private get isAdditive(): boolean {
        return this.measure.op === 'count' || this.measure.op === 'sum';
    }

    private body(): ReportBlockBody {
        switch (this.block.type) {
            case 'number': {
                const value = this.result.rows[0]?.value ?? null;
                return value === null
                    ? { kind: 'empty' }
                    : { kind: 'number', text: this.text(value) };
            }
            case 'pie':
            case 'bar':
            case 'line':
                return this.chart(this.block.type);
            case 'table':
                return this.table();
            default:
                return {
                    kind: 'error',
                    text: this.context.translate('REPORT.BLOCK.UNKNOWN_TYPE')
                };
        }
    }

    private notes(): string[] {
        const { translate } = this.context;
        const notes: string[] = [];
        const undated = this.result.rows.filter(row => this.isUndated(row));
        if (undated.length > 0) {
            const value = undated
                .map(({ keys, value }) => {
                    const text = value === null ? '–' : this.text(value);
                    return keys.length > 1 ? `${this.label(keys[1], 1)} ${text}` : text;
                })
                .join(', ');
            notes.push(translate('REPORT.BLOCK.WITHOUT_TIME', { value }));
        }
        if (this.result.isTruncated) {
            notes.push(translate('REPORT.BLOCK.TRUNCATED'));
        }
        for (const warning of this.result.warnings) {
            if (warning.code === 'unknownValue') {
                const names = warning.values.join(', ');
                notes.push(translate('REPORT.BLOCK.UNKNOWN_VALUES', { names }));
            }
        }
        const coverage = this.coverage();
        return coverage ? [...notes, coverage] : notes;
    }

    private coverage(): string {
        const { translate } = this.context;
        const { counted, total } = this.result.coverage ?? { counted: 0, total: 0 };
        if (total === 0) {
            return '';
        }
        return translate('REPORT.BLOCK.COVERAGE', {
            counted: counted.toLocaleString('en-US'),
            total: total.toLocaleString('en-US')
        });
    }

    /** A row without a time has no place on the time axis of a chart. */
    private isUndated({ keys }: ReportRow): boolean {
        const isAxis = this.block.type === 'bar' || this.block.type === 'line';
        return isAxis && !!this.groups[0]?.bucket && !!keys[0].isNull;
    }

    private chart(type: ReportChartBody['type']): ReportChartBody | { kind: 'empty' } {
        const grid = this.grid();
        const isEmptyPie = type === 'pie' && grid.values.every(([value]) => !value);
        if (grid.categories.length === 0 || isEmptyPie) {
            return { kind: 'empty' };
        }
        const bucket = this.groups[0].bucket;
        return {
            kind: 'chart',
            type,
            labels: grid.categories.map(key => this.label(key, 0)),
            ticks: grid.categories.map(key => this.tick(key)),
            axisTitle: bucket === 'week' ? this.context.translate('REPORT.VALUE.WEEK_AXIS') : '',
            isTime: !!bucket,
            isStacked: grid.series.length > 1 && this.isAdditive,
            series: this.series(grid, type === 'pie'),
            measure: this.measure
        };
    }

    private series({ categories, series, values }: Grid, isPie: boolean): ReportSeries[] {
        const { colors } = this.context;
        const colorOf = (key: ReportKey, index: number): string =>
            key.color ??
            (key.isNull || key.isOther
                ? colors.neutral
                : colors.series[index % colors.series.length]);
        return series.map((key, column) => ({
            label: key ? this.label(key, 1) : this.measureName(),
            values: values.map(row => row[column]),
            colors: categories.map((category, index) =>
                key ? colorOf(key, column) : colorOf(category, isPie ? index : 0)
            )
        }));
    }

    private table(): ReportTableBody | { kind: 'empty' } {
        const { categories, series, values } = this.grid();
        if (categories.length === 0) {
            return { kind: 'empty' };
        }
        return {
            kind: 'table',
            head: [
                this.context.translate(`REPORT.FIELD.${this.groups[0].field}`),
                ...series.map(key => (key ? this.label(key, 1) : this.measureName()))
            ],
            rows: categories.map((category, index) => ({
                label: this.label(category, 0),
                values: values[index].map(value => (value === null ? '' : this.text(value)))
            }))
        };
    }

    private grid(): Grid {
        const rows = this.result.rows.filter(row => !this.isUndated(row));
        const hasSeries = this.groups.length > 1;
        const categories = ReportViewConverter.distinct(rows.map(({ keys }) => keys[0]));
        const seriesKeys = ReportViewConverter.distinct(
            hasSeries ? rows.map(({ keys }) => keys[1]) : []
        );
        const rank = (key: ReportKey): number => (key.isNull ? 2 : key.isOther ? 1 : 0);
        const series = hasSeries
            ? [...seriesKeys].sort((a, b) => rank(a) - rank(b))
            : ([null] as null[]);

        const known = new Map(rows.map(row => [this.cellId(row.keys), row.value]));
        const missing = this.isAdditive ? 0 : null;
        const values = categories.map(category =>
            series.map(key => {
                const value = known.get(this.cellId(key ? [category, key] : [category]));
                return value === undefined ? missing : value;
            })
        );
        return { categories, series, values };
    }

    private cellId(keys: ReportKey[]): string {
        return keys.map(key => ReportViewConverter.keyId(key)).join('\n');
    }

    private static distinct(keys: ReportKey[]): ReportKey[] {
        return [...new Map(keys.map(key => [ReportViewConverter.keyId(key), key])).values()];
    }

    private static keyId({ isNull, isOther, label, ids }: ReportKey): string {
        return JSON.stringify([!!isNull, !!isOther, label, ids]);
    }

    private text(value: number): string {
        return ReportViewConverter.toText(value, this.measure);
    }

    private measureName(): string {
        const { op, field } = this.measure;
        const name = op === 'count' ? `count_${this.block.query?.entity}` : `${op}_${field}`;
        return this.context.translate(`REPORT.MEASURE.${name}`);
    }

    private label(key: ReportKey, group: number): string {
        const { translate } = this.context;
        if (key.isNull) {
            return translate('REPORT.VALUE.NONE');
        }
        if (key.isOther) {
            return translate('REPORT.VALUE.OTHER');
        }
        const { field, bucket } = this.groups[group];
        if (field === 'isOpen') {
            return translate(key.label === 'true' ? 'REPORT.VALUE.OPEN' : 'REPORT.VALUE.CLOSED');
        }
        if (bucket === 'month') {
            return UiDate.format(parseISO(key.label), 'LLLL yyyy');
        }
        if (bucket) {
            const day = UiDate.format(parseISO(key.label), UI_DATE_PATTERN);
            return bucket === 'week' ? translate('REPORT.VALUE.WEEK', { day }) : day;
        }
        return key.idIssuePublic ? `#${key.idIssuePublic} ${key.label}` : key.label;
    }

    private tick(key: ReportKey): string {
        const { bucket } = this.groups[0];
        if (!bucket || key.isNull) {
            return this.label(key, 0);
        }
        return UiDate.format(parseISO(key.label), bucket === 'month' ? 'LLL yyyy' : 'LLL d');
    }
}
