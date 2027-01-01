import { ChartOptions, TooltipItem } from 'chart.js';
import { describe, expect, it } from 'vitest';
import { ReportChartBody } from '../entity/report-block-view.entity';
import { ReportChartConverter } from './report-chart.converter';

const body = (over: Partial<ReportChartBody> = {}): ReportChartBody => ({
    kind: 'chart',
    type: 'bar',
    labels: ['New', 'Done'],
    ticks: ['New', 'Done'],
    axisTitle: '',
    isTime: false,
    isStacked: false,
    series: [{ label: 'Tasks', values: [3, 2], colors: ['#1', '#2'] }],
    measure: { kind: 'measure', op: 'count' },
    ...over
});

const SECONDS = { kind: 'measure', op: 'sum', field: 'tracked' } as const;

const options = (over?: Partial<ReportChartBody>) =>
    ReportChartConverter.toConfig(body(over)).options as ChartOptions<'bar'>;

describe('ReportChartConverter', () => {
    it('lays categories out as rows and time as columns', () => {
        expect(options().indexAxis).toBe('y');
        expect(options({ isTime: true }).indexAxis).toBe('x');
    });

    it('grows with the number of rows up to a page', () => {
        const rows = (count: number) => body({ labels: Array<string>(count).fill('x') });
        expect(ReportChartConverter.toHeight(rows(2))).toBe(260);
        expect(ReportChartConverter.toHeight(rows(20))).toBe(620);
        expect(ReportChartConverter.toHeight(rows(100))).toBe(900);
        expect(ReportChartConverter.toHeight({ ...rows(100), isTime: true })).toBe(260);
    });

    it('stacks only the series that add up', () => {
        expect(options({ isStacked: true }).scales?.['x']?.stacked).toBe(true);
        expect(options().scales?.['x']?.stacked).toBe(false);
    });

    it('shows a legend only for more series', () => {
        const [first] = body().series;
        expect(options().plugins?.legend?.display).toBe(false);
        expect(options({ series: [first, first] }).plugins?.legend?.display).toBe(true);
    });

    it('draws seconds in hours and names them as a duration', () => {
        const over = {
            measure: SECONDS,
            series: [{ label: 'Tracked time', values: [5400, null], colors: ['#1', '#2'] }]
        };
        const label = options(over).plugins?.tooltip?.callbacks?.label as (
            item: Partial<TooltipItem<'bar'>>
        ) => string;

        expect(ReportChartConverter.toConfig(body(over)).data.datasets[0].data).toEqual([
            1.5,
            null
        ]);
        expect(label({ datasetIndex: 0, dataIndex: 0 })).toBe('Tracked time: 1h 30m');
    });

    it('draws the time from start to close in days', () => {
        const over = {
            measure: { kind: 'measure', op: 'median', field: 'cycleTime' } as const,
            series: [{ label: 'Median cycle time', values: [129_600], colors: ['#1'] }]
        };
        const ticks = options({ ...over, isTime: true }).scales?.['y']?.ticks as unknown as {
            callback: (value: number) => string;
        };
        expect(ReportChartConverter.toConfig(body(over)).data.datasets[0].data).toEqual([1.5]);
        expect(ticks.callback(1.5)).toBe('1.5d');
    });

    it('writes the value next to the label of a slice', () => {
        const config = ReportChartConverter.toConfig(body({ type: 'pie' }));
        expect(config.data.labels).toEqual(['New (3)', 'Done (2)']);
    });

    it('keeps the gaps of a line', () => {
        const [dataset] = ReportChartConverter.toConfig(body({ type: 'line' })).data.datasets;
        expect(dataset).toMatchObject({ spanGaps: false, borderColor: '#1' });
    });
});
