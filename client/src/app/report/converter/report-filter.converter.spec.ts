import en from 'src/assets/i18n/en.json';
import { describe, expect, it } from 'vitest';
import { ReportDefinition, ReportFilter, ReportFilterValues } from '../model/report.model';
import { ReportFilterConverter } from './report-filter.converter';

const translate = (key: string, params: Record<string, unknown> = {}): string =>
    (key.split('.').reduce<unknown>((node, part) => (node as never)[part], en) as string).replace(
        /{{(\w+)}}/g,
        (_, name: string) => String(params[name])
    );

const PERIOD: ReportFilter = {
    id: 'period',
    control: 'dateRange',
    targets: { issue: 'createdAt', track: 'startAt' },
    default: { within: '30d' }
};
const PEOPLE: ReportFilter = {
    id: 'people',
    control: 'users',
    targets: { issue: 'assignee', track: 'user' }
};
const STATES: ReportFilter = { id: 'states', control: 'states', targets: { issue: 'state' } };

const definition = (
    filters: ReportFilter[] = [PERIOD, PEOPLE, STATES],
    over: Partial<ReportDefinition> = {}
): ReportDefinition => ({ v: 1, filters, blocks: [], ...over });

describe('ReportFilterConverter', () => {
    describe('address', () => {
        const toParam = (values: ReportFilterValues) =>
            ReportFilterConverter.toParam(definition(), values);
        const fromParam = (raw: string | null) =>
            ReportFilterConverter.fromParam(definition(), raw);

        it('holds only what differs from the defaults', () => {
            expect(toParam({ period: { within: '30d' }, people: null })).toBeNull();
            expect(toParam({ period: { within: '7d' }, people: [1] })).toBe(
                '{"period":{"within":"7d"},"people":[1]}'
            );
        });

        it('remembers a lifted default', () => {
            expect(toParam({ period: null })).toBe('{"period":null}');
            expect(fromParam('{"period":null}')).toEqual({ period: null });
        });

        it.each([null, '', '{', '[]', '5', 'null'])('ignores %s', raw => {
            expect(fromParam(raw)).toEqual({});
        });

        it('ignores filters the report does not have', () => {
            expect(fromParam('{"gone":[1],"people":[2]}')).toEqual({ people: [2] });
        });

        it('keeps a value for the server to judge', () => {
            expect(fromParam('{"people":"x"}')).toEqual({ people: 'x' });
        });
    });

    it('prefers a chosen value over the default', () => {
        const values = { period: null, people: [1] };
        expect(ReportFilterConverter.toValues(definition(), {})).toEqual({
            period: { within: '30d' },
            people: null,
            states: null
        });
        expect(ReportFilterConverter.toValues(definition(), values)).toEqual({
            ...values,
            states: null
        });
    });

    it('writes the chosen values as defaults and drops a lifted one', () => {
        const saved = ReportFilterConverter.withDefaults(definition(), {
            period: null,
            people: [1]
        });
        expect(saved.filters.map(filter => filter.default)).toEqual([undefined, [1], undefined]);
        expect('default' in saved.filters[0]).toBe(false);
    });

    it('names a filter by its fields, each once', () => {
        const label = (targets: ReportFilter['targets']) =>
            ReportFilterConverter.toLabel({ ...PEOPLE, targets }, translate);

        expect(label({ issue: 'assignee', track: 'user' })).toBe('Assignee / Person');
        expect(label({ issue: 'author', track: 'author' })).toBe('Author');
    });

    describe('options', () => {
        const names = (filter: ReportFilter, value: ReportFilterValues[string], def?: object) =>
            ReportFilterConverter.toOptions(
                definition([filter], def),
                filter,
                {
                    users: [{ idUser: 1, name: 'Jana' }],
                    states: [{ name: 'New' }],
                    severities: [{ name: 'High', color: '#f00' }]
                },
                value,
                translate
            );

        it('offers no value for names', () => {
            expect(names(STATES, null)).toEqual([
                { value: 'New', label: 'New' },
                { value: null, label: 'No value' }
            ]);
        });

        it('offers no value for people only where a task can be unassigned', () => {
            const AUTHOR: ReportFilter = { ...PEOPLE, targets: { issue: 'author' } };
            const labels = (filter: ReportFilter, def?: object) =>
                names(filter, null, def).map(option => option.label);

            expect(labels(PEOPLE)).toEqual(['Jana', 'No value']);
            expect(labels(AUTHOR)).toEqual(['Jana']);
            const blocks = [{ id: 'b', type: 'number', w: 4, filters: { people: 'assignee' } }];
            expect(labels(AUTHOR, { blocks })).toEqual(['Jana', 'No value']);
        });

        it('keeps chosen values that are not offered', () => {
            expect(names(PEOPLE, [1, 9]).at(-1)).toEqual({ value: 9, label: 'Unknown user' });
            expect(names(STATES, ['Gone']).at(-1)).toEqual({ value: 'Gone', label: 'Gone' });
        });

        it('shows the id of a person while the names are not loaded', () => {
            const choices = ReportFilterConverter.toOptions(
                definition(),
                PEOPLE,
                {},
                [1],
                translate
            );
            expect(choices.at(-1)).toEqual({ value: 1, label: '#1' });
        });

        it('carries the color of a severity', () => {
            const filter: ReportFilter = {
                id: 's',
                control: 'severities',
                targets: { issue: 'severity' }
            };
            expect(names(filter, null)[0]).toEqual({
                value: 'High',
                label: 'High',
                color: '#f00'
            });
        });
    });

    describe('period', () => {
        const presets = (value: ReportFilterValues[string], filter = PERIOD) =>
            ReportFilterConverter.toPresets(filter, value, translate);

        it('offers 7, 30 and 90 days and the windows of the report and the address', () => {
            expect(presets(null).map(preset => preset.value)).toEqual(['7d', '30d', '90d']);
            const filter = { ...PERIOD, default: { within: '14d' } };
            expect(presets({ within: '12h' }, filter)).toEqual([
                { value: '7d', label: 'Last 7 days' },
                { value: '30d', label: 'Last 30 days' },
                { value: '90d', label: 'Last 90 days' },
                { value: '14d', label: 'Last 14 days' },
                { value: '12h', label: 'Last 12h' }
            ]);
        });

        it('turns a range of local days into dates and back', () => {
            const range = ReportFilterConverter.toRange({ from: '2026-12-01', to: '2026-12-29' });
            expect(range).toEqual({ from: new Date(2026, 11, 1), to: new Date(2026, 11, 29) });
            expect(ReportFilterConverter.fromRange(range)).toEqual({
                from: '2026-12-01',
                to: '2026-12-29'
            });
            expect(ReportFilterConverter.fromRange({ preset: '7d' })).toEqual({ within: '7d' });
            expect(ReportFilterConverter.toRange({ within: '7d' })).toEqual({ preset: '7d' });
            expect(ReportFilterConverter.fromRange(null)).toBeNull();
        });

        it.each(['x', 5, [1], { from: 'yesterday' }, { within: 3 }])(
            'shows nothing for the malformed value %j',
            value => {
                expect(ReportFilterConverter.toRange(value as never)).toBeNull();
                expect(() => presets(value as never)).not.toThrow();
            }
        );
    });

    describe('summary', () => {
        const summary = (values: ReportFilterValues) =>
            ReportFilterConverter.toSummary(
                definition(),
                { users: [{ idUser: 1, name: 'Jana' }], states: [] },
                values,
                translate
            );

        it('names the period, the people and what is not filtered', () => {
            expect(summary({ people: [1, 9, null] })).toEqual([
                { label: 'Created / Tracked on', text: 'Last 30 days' },
                { label: 'Assignee / Person', text: 'Jana, No value, Unknown user' },
                { label: 'Status', text: 'All' }
            ]);
        });

        it.each([
            [{ from: '2026-12-01' }, 'From Dec 1, 2026'],
            [{ to: '2026-12-01' }, 'Until Dec 1, 2026'],
            [{ from: '2026-12-01', to: '2026-12-29' }, 'Dec 1, 2026 – Dec 29, 2026']
        ])('writes %j as %s', (period, text) => {
            expect(summary({ period })[0].text).toBe(text);
        });
    });
});
