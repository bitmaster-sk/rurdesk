import { ReportColumn } from '../model/report.model';

export interface ReportSeries {
    label: string;
    values: (number | null)[];
    /** One color for each value. */
    colors: string[];
}

export interface ReportChartBody {
    kind: 'chart';
    type: 'pie' | 'bar' | 'line';
    labels: string[];
    /** The labels as short as the axis needs them. */
    ticks: string[];
    axisTitle: string;
    isTime: boolean;
    isStacked: boolean;
    series: ReportSeries[];
    measure: ReportColumn;
}

export interface ReportTableBody {
    kind: 'table';
    head: string[];
    rows: { label: string; values: string[] }[];
}

export type ReportBlockBody =
    | { kind: 'number'; text: string }
    | { kind: 'text'; text: string }
    | { kind: 'loading' }
    /** Says that there are no data unless it has a text of its own. */
    | { kind: 'empty'; text?: string }
    | { kind: 'error'; text: string }
    | ReportChartBody
    | ReportTableBody;

export interface ReportBlockView {
    id: string;
    title: string;
    width: number;
    body: ReportBlockBody;
    notes: string[];
}
