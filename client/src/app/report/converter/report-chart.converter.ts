import { ChartConfiguration, ChartDataset, ChartOptions } from 'chart.js';
import { ReportChartBody, ReportSeries } from '../entity/report-block-view.entity';
import { ReportViewConverter } from './report-view.converter';

const HEIGHT = 260;
const MAX_HEIGHT = 900;
const ROW_HEIGHT = 28;
const AXIS_HEIGHT = 60;
const HOUR = 3600;
const DAY = 24 * HOUR;

export abstract class ReportChartConverter {
    public static toConfig(body: ReportChartBody): ChartConfiguration {
        const isPie = body.type === 'pie';
        return {
            type: body.type,
            data: {
                labels: isPie ? ReportChartConverter.sliceLabels(body) : body.labels,
                datasets: body.series.map(series => ReportChartConverter.dataset(body, series))
            },
            options: isPie
                ? ReportChartConverter.pieOptions(body)
                : ReportChartConverter.axisOptions(body)
        };
    }

    /** Height in pixels; a row for each category, but never more than a printed page. */
    public static toHeight(body: ReportChartBody): number {
        if (!ReportChartConverter.hasRows(body)) {
            return HEIGHT;
        }
        const height = body.labels.length * ROW_HEIGHT + AXIS_HEIGHT;
        return Math.min(Math.max(height, HEIGHT), MAX_HEIGHT);
    }

    private static hasRows(body: ReportChartBody): boolean {
        return body.type === 'bar' && !body.isTime;
    }

    /** Work is drawn in hours, calendar time in days. */
    private static unitOf({ measure }: ReportChartBody): number {
        if (ReportViewConverter.isCalendar(measure)) {
            return DAY;
        }
        return ReportViewConverter.isWork(measure) ? HOUR : 1;
    }

    private static dataset(body: ReportChartBody, series: ReportSeries): ChartDataset {
        const unit = ReportChartConverter.unitOf(body);
        const data = series.values.map(value => (value === null ? null : value / unit));
        if (body.type === 'line') {
            const color = series.colors[0];
            return {
                type: 'line',
                label: series.label,
                data,
                borderColor: color,
                backgroundColor: color,
                borderWidth: 2,
                pointRadius: 3,
                spanGaps: false
            };
        }
        const dataset = { label: series.label, data, backgroundColor: series.colors };
        return body.type === 'pie'
            ? { ...dataset, type: 'pie', borderWidth: 2 }
            : { ...dataset, type: 'bar', maxBarThickness: 28, borderRadius: 3 };
    }

    private static sliceLabels({ labels, series, measure }: ReportChartBody): string[] {
        return labels.map(
            (label, index) =>
                `${label} (${ReportViewConverter.toText(series[0].values[index] ?? 0, measure)})`
        );
    }

    private static pieOptions(body: ReportChartBody): ChartOptions {
        return {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'right', labels: { boxWidth: 10, boxHeight: 10 } },
                tooltip: {
                    callbacks: { label: ({ dataIndex }) => body.labels[dataIndex] }
                }
            }
        };
    }

    private static axisOptions(body: ReportChartBody): ChartOptions {
        const hasRows = ReportChartConverter.hasRows(body);
        const unit = ReportChartConverter.unitOf(body);
        const categories = {
            stacked: body.isStacked,
            grid: { display: false },
            title: { display: body.axisTitle !== '', text: body.axisTitle },
            ticks: { callback: (_: unknown, index: number) => body.ticks[index] }
        };
        const values = {
            stacked: body.isStacked,
            beginAtZero: true,
            ticks:
                unit === 1
                    ? { precision: body.measure.op === 'count' ? 0 : undefined }
                    : {
                          callback: (value: string | number) =>
                              `${value}${unit === DAY ? 'd' : 'h'}`
                      }
        };
        return {
            responsive: true,
            maintainAspectRatio: false,
            indexAxis: hasRows ? 'y' : 'x',
            scales: hasRows ? { x: values, y: categories } : { x: categories, y: values },
            plugins: {
                legend: {
                    display: body.series.length > 1,
                    position: 'bottom',
                    labels: { boxWidth: 10, boxHeight: 10 }
                },
                tooltip: {
                    callbacks: {
                        label: ({ datasetIndex, dataIndex }) => {
                            const { label, values } = body.series[datasetIndex];
                            const text = ReportViewConverter.toText(
                                values[dataIndex] ?? 0,
                                body.measure
                            );
                            return `${label}: ${text}`;
                        }
                    }
                }
            }
        };
    }
}
