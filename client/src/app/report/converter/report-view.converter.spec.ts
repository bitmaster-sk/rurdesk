import en from 'src/assets/i18n/en.json';
import { describe, expect, it } from 'vitest';
import { ReportChartBody, ReportTableBody } from '../entity/report-block-view.entity';
import { ReportBlock, ReportColumn, ReportKey, ReportResult } from '../model/report.model';
import { ReportViewContext, ReportViewConverter } from './report-view.converter';

const COLORS = { series: ['#s0', '#s1', '#s2'], neutral: '#n' };

const context: ReportViewContext = {
    colors: COLORS,
    translate: (key, params = {}) => {
        const text = key
            .split('.')
            .reduce<unknown>((node, part) => (node as never)[part], en) as string;
        return text.replace(/{{(\w+)}}/g, (_, name: string) => String(params[name]));
    }
};

const block = (over: Partial<ReportBlock> = {}): ReportBlock => ({
    id: 'b',
    type: 'bar',
    title: 'Title',
    w: 6,
    query: { entity: 'issue', measure: { op: 'count' } },
    ...over
});

const key = (label: string, over: Partial<ReportKey> = {}): ReportKey => ({
    label,
    ids: [],
    ...over
});
const NONE = key('', { isNull: true });
const OTHER = key('', { isOther: true });

const group = (field: string, over: Partial<ReportColumn> = {}): ReportColumn => ({
    kind: 'group',
    field,
    ...over
});
const COUNT: ReportColumn = { kind: 'measure', op: 'count' };
const TRACKED: ReportColumn = { kind: 'measure', op: 'sum', field: 'tracked' };
const MEDIAN_CYCLE: ReportColumn = { kind: 'measure', op: 'median', field: 'cycleTime' };
const AVG_POINTS: ReportColumn = { kind: 'measure', op: 'avg', field: 'points' };

const result = (
    columns: ReportColumn[],
    rows: [ReportKey[], number | null][],
    over: Partial<ReportResult> = {}
): ReportResult => ({
    id: 'b',
    status: 'ok',
    warnings: [],
    columns,
    rows: rows.map(([keys, value]) => ({ keys, value })),
    hasOther: false,
    isTruncated: false,
    ...over
});

const view = (definition: ReportBlock, res?: ReportResult) =>
    ReportViewConverter.toView(definition, res, context);
const chart = (definition: ReportBlock, res: ReportResult) =>
    view(definition, res).body as ReportChartBody;
const table = (res: ReportResult) => view(block({ type: 'table' }), res).body as ReportTableBody;

describe('ReportViewConverter', () => {
    describe('values', () => {
        it.each([
            [5400, '1h 30m'],
            [7200, '2h'],
            [5429.7, '1h 30m'],
            [90 * 3600, '90h'],
            [45.4, '45s'],
            [59.8, '1m'],
            [0, '0m']
        ])('shows %s seconds as %s', (seconds, text) => {
            expect(ReportViewConverter.toText(seconds, TRACKED)).toBe(text);
        });

        it.each([
            [13 * 86_400 + 4 * 3600, '13d 4h'],
            [90 * 3600, '3d 18h'],
            [5 * 3600, '5h'],
            [45, '45s'],
            [0, '0m']
        ])('shows %s seconds from start to close as %s', (seconds, text) => {
            expect(ReportViewConverter.toText(seconds, MEDIAN_CYCLE)).toBe(text);
        });

        it('shows counts whole and points and averages with one decimal at most', () => {
            expect(ReportViewConverter.toText(1234, COUNT)).toBe('1,234');
            expect(ReportViewConverter.toText(2.3456, AVG_POINTS)).toBe('2.3');
            expect(ReportViewConverter.toText(3, AVG_POINTS)).toBe('3');
        });
    });

    describe('number', () => {
        const number = block({ type: 'number' });

        it('keeps zero a number and a missing value no data', () => {
            expect(view(number, result([COUNT], [[[], 0]])).body).toEqual({
                kind: 'number',
                text: '0'
            });
            expect(view(number, result([AVG_POINTS], [[[], null]])).body).toEqual({
                kind: 'empty'
            });
        });
    });

    describe('labels and colors', () => {
        it('names a missing value and the rest, in the neutral color', () => {
            const body = chart(
                block({ type: 'pie' }),
                result(
                    [group('state'), COUNT],
                    [
                        [[key('New')], 3],
                        [[key('Done')], 2],
                        [[OTHER], 4],
                        [[NONE], 1]
                    ]
                )
            );

            expect(body.labels).toEqual(['New', 'Done', 'Other', 'No value']);
            expect(body.series[0].colors).toEqual(['#s0', '#s1', '#n', '#n']);
        });

        it('takes the color of a severity from the server', () => {
            const rows: [ReportKey[], number][] = [
                [[key('High', { color: '#f00' })], 3],
                [[key('Low')], 2]
            ];
            const res = result([group('severity'), COUNT], rows);

            expect(chart(block({ type: 'pie' }), res).series[0].colors).toEqual(['#f00', '#s1']);
            expect(chart(block(), res).series[0].colors).toEqual(['#f00', '#s0']);
        });

        it('names open and closed tasks', () => {
            const res = result(
                [group('isOpen'), COUNT],
                [
                    [[key('true')], 3],
                    [[key('false')], 2]
                ]
            );
            expect(chart(block(), res).labels).toEqual(['Open', 'Closed']);
        });

        it('names a task with its number', () => {
            const res = result(
                [group('issue'), TRACKED],
                [[[key('Login', { idIssuePublic: 12 })], 60]]
            );
            expect(table(res).rows[0].label).toBe('#12 Login');
        });

        it.each([
            ['day', '2026-12-28', 'Dec 28, 2026', 'Dec 28'],
            ['week', '2026-12-28', 'Week of Dec 28, 2026', 'Dec 28'],
            ['month', '2026-12-01', 'December 2026', 'Dec 2026']
        ] as const)('names a %s', (bucket, label, text, tick) => {
            const body = chart(
                block({ type: 'line' }),
                result([group('createdAt', { bucket }), COUNT], [[[key(label)], 1]])
            );
            expect(body.labels).toEqual([text]);
            expect(body.ticks).toEqual([tick]);
        });
    });

    describe('series', () => {
        const columns = [group('state'), group('assignee'), COUNT];
        const rows: [ReportKey[], number][] = [
            [[key('New'), key('Jana', { ids: [1] })], 3],
            [[key('New'), NONE], 1],
            [[key('Done'), key('Jana', { ids: [2] })], 2]
        ];

        it('turns the second group into series and fills a missing count with zero', () => {
            const body = chart(block(), result(columns, rows));

            expect(body.isStacked).toBe(true);
            expect(body.series).toEqual([
                { label: 'Jana', values: [3, 0], colors: ['#s0', '#s0'] },
                { label: 'Jana', values: [0, 2], colors: ['#s1', '#s1'] },
                { label: 'No value', values: [1, 0], colors: ['#n', '#n'] }
            ]);
        });

        it('leaves a missing average empty and puts averages side by side', () => {
            const body = chart(
                block(),
                result([group('state'), group('assignee'), AVG_POINTS], rows)
            );
            expect(body.isStacked).toBe(false);
            expect(body.series[0].values).toEqual([3, null]);
        });

        it('shows two groups of a table as rows and columns', () => {
            expect(table(result(columns, rows))).toEqual({
                kind: 'table',
                head: ['Status', 'Jana', 'Jana', 'No value'],
                rows: [
                    { label: 'New', values: ['3', '0', '1'] },
                    { label: 'Done', values: ['0', '2', '0'] }
                ]
            });
        });

        it('leaves the cell of a missing average empty', () => {
            const body = table(result([group('state'), group('assignee'), AVG_POINTS], rows));
            expect(body.rows[1].values).toEqual(['', '2', '']);
        });

        it('names the value of a table with one group', () => {
            const res = result([group('user'), TRACKED], [[[key('Jana')], 3600]]);
            expect(table(res)).toEqual({
                kind: 'table',
                head: ['Person', 'Tracked time'],
                rows: [{ label: 'Jana', values: ['1h'] }]
            });
        });
    });

    describe('time axis', () => {
        const columns = [group('createdAt', { bucket: 'day' }), AVG_POINTS];

        it('keeps a gap for a day without a value', () => {
            const body = chart(
                block({ type: 'line' }),
                result(columns, [
                    [[key('2026-12-27')], 2],
                    [[key('2026-12-28')], null]
                ])
            );
            expect(body.series[0].values).toEqual([2, null]);
        });

        it('moves tasks without a date from the chart to a note', () => {
            const res = result(columns, [
                [[key('2026-12-27')], 2],
                [[NONE], 4.5]
            ]);
            const line = view(block({ type: 'line' }), res);

            expect((line.body as ReportChartBody).labels).toEqual(['Dec 27, 2026']);
            expect(line.notes).toEqual(['Without a date: 4.5']);
        });

        it('lists what has no date by series', () => {
            const res = result(
                [columns[0], group('state'), COUNT],
                [
                    [[key('2026-12-27'), key('New')], 2],
                    [[NONE, key('New')], 4],
                    [[NONE, NONE], 1]
                ]
            );
            expect(view(block({ type: 'line' }), res).notes).toEqual([
                'Without a date: New 4, No value 1'
            ]);
        });
    });

    describe('state of a block', () => {
        it('shows no data for no rows and for a pie of zeros', () => {
            const columns = [group('state'), COUNT];
            expect(view(block(), result(columns, [])).body).toEqual({ kind: 'empty' });
            expect(view(block({ type: 'pie' }), result(columns, [[[key('New')], 0]])).body).toEqual(
                { kind: 'empty' }
            );
        });

        it('explains the error of the server', () => {
            const failed = result([], [], {
                status: 'error',
                error: { code: 'TIMEOUT', message: 'raw' }
            });
            expect(view(block(), failed).body).toEqual({
                kind: 'error',
                text: en.REPORT.BLOCK.ERROR.TIMEOUT
            });
            failed.error!.code = 'SOMETHING_NEW';
            expect(view(block(), failed).body).toEqual({
                kind: 'error',
                text: en.REPORT.BLOCK.ERROR.INTERNAL
            });
            expect(view(block(), undefined).body.kind).toBe('error');
        });

        it('explains a type it does not know', () => {
            const unknown = block({ type: 'map' as never });
            expect(view(unknown, result([COUNT], [[[], 1]])).body).toEqual({
                kind: 'error',
                text: en.REPORT.BLOCK.UNKNOWN_TYPE
            });
        });

        it('says whether the data of a block are on their way', () => {
            const pending = (isLoading: boolean) =>
                ReportViewConverter.toPending(block(), isLoading, context).body;
            expect(pending(true)).toEqual({ kind: 'loading' });
            expect(pending(false)).toEqual({ kind: 'empty', text: en.REPORT.BLOCK.NO_RESULT });
        });

        it('needs no data for a text', () => {
            const text = block({ type: 'text', text: 'a', query: undefined });
            expect(ReportViewConverter.toPending(text, true, context).body).toEqual({
                kind: 'text',
                text: 'a'
            });
        });

        it('needs no result for a text', () => {
            expect(view(block({ type: 'text', text: 'a\nb', query: undefined })).body).toEqual({
                kind: 'text',
                text: 'a\nb'
            });
        });

        it('draws medians side by side with a gap where there is none', () => {
            const week = group('closedAt', { bucket: 'week' });
            const first = key('2026-12-21');
            const res = result(
                [week, group('state'), MEDIAN_CYCLE],
                [
                    [[first, key('Done')], 60],
                    [[first, key('Cancelled')], null],
                    [[key('2026-12-28'), key('Done')], 120]
                ]
            );
            const body = chart(block(), res);
            expect(body.isStacked).toBe(false);
            expect(body.series.map(({ values }) => values)).toEqual([
                [60, 120],
                [null, null]
            ]);
        });

        it('notes how many closed tasks are counted', () => {
            const noted = (coverage?: ReportResult['coverage']) =>
                view(block(), result([group('state'), COUNT], [[[key('New')], 1]], { coverage }))
                    .notes;
            expect(noted({ counted: 12, total: 1400 })).toEqual([
                '12 of 1,400 closed tasks counted'
            ]);
            expect(noted({ counted: 0, total: 0 })).toEqual([]);
            expect(noted()).toEqual([]);
        });

        it('notes left out groups and values that no longer exist', () => {
            const res = result([group('state'), COUNT], [[[key('New')], 1]], {
                isTruncated: true,
                warnings: [{ code: 'unknownValue', values: ['Old', 'Older'] }]
            });
            expect(view(block(), res).notes).toEqual([
                en.REPORT.BLOCK.TRUNCATED,
                'These values no longer exist: Old, Older'
            ]);
        });
    });
});
