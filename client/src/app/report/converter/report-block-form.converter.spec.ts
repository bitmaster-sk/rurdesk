import { ReportFixture } from 'src/testing/report.fixture';
import { describe, expect, it } from 'vitest';
import {
    ReportBlock,
    ReportBlockType,
    ReportEntity,
    ReportFilter,
    ReportQuery
} from '../model/report.model';
import { ReportBlockFormConverter as Form } from './report-block-form.converter';
import { ReportStarterConverter } from './report-starter.converter';

const { catalog } = ReportFixture;
const TIME_FIELDS = ['createdAt', 'updatedAt', 'closedAt', 'startAt'];
const FILTERS: ReportFilter[] = [
    { id: 'period', control: 'dateRange', targets: { issue: 'createdAt', track: 'startAt' } },
    { id: 'people', control: 'users', targets: { issue: 'assignee' } }
];

const base = (query: Partial<ReportQuery> = {}, over: Partial<ReportBlock> = {}): ReportBlock => ({
    id: 'a',
    type: 'bar',
    title: 'A',
    w: 6,
    query: { entity: 'issue', measure: { op: 'count' }, groupBy: [{ field: 'state' }], ...query },
    ...over
});
const isValid = (block: ReportBlock) => Form.errors(block, catalog).length === 0;

/** The rules of the server that a catalog alone does not state. */
function brokenRules({ type, query }: ReportBlock): string[] {
    const kind = catalog.blocks.find(known => known.type === type)!;
    const entity = catalog.entities.find(({ name }) => name === query!.entity)!;
    const groups = query!.groupBy ?? [];
    const fields = groups.map(({ field }) => field);
    const rules: [string, boolean][] = [
        ['group count', groups.length >= kind.minGroups && groups.length <= kind.maxGroups],
        ['unique groups', new Set(fields).size === fields.length],
        ['time first', !fields.slice(1).some(field => TIME_FIELDS.includes(field))],
        ['known groups', fields.every(field => entity.fields.some(({ name }) => name === field))],
        [
            'buckets of time only',
            groups.every(({ field, bucket }) => TIME_FIELDS.includes(field) === !!bucket)
        ],
        [
            'known measure',
            entity.measures.some(
                ({ op, field }) => op === query!.measure.op && field === query!.measure.field
            )
        ],
        [
            'known conditions',
            Object.keys(query!.where ?? {}).every(key => entity.where.some(w => w.key === key))
        ]
    ];
    return rules.filter(([, isKept]) => !isKept).map(([name]) => name);
}

describe('ReportBlockFormConverter', () => {
    it('starts a new block with tasks by status', () => {
        expect(Form.create(catalog, 'x')).toEqual({
            id: 'x',
            type: 'bar',
            title: '',
            w: 6,
            query: { entity: 'issue', measure: { op: 'count' }, groupBy: [{ field: 'state' }] }
        });
    });

    it('stays within the rules for every offered combination', () => {
        const types = catalog.blocks.filter(({ hasQuery }) => hasQuery).map(({ type }) => type);
        const broken: string[] = [];
        let count = 0;
        const check = (block: ReportBlock) => {
            count++;
            const rules = brokenRules(block);
            if (rules.length > 0) {
                broken.push(`${JSON.stringify(block)}: ${rules.join(', ')}`);
            }
        };
        for (const type of types) {
            for (const { name, measures } of catalog.entities) {
                const start = Form.withEntity(
                    Form.withType(Form.create(catalog, 'x'), type, catalog),
                    name,
                    catalog,
                    []
                );
                for (const measure of measures) {
                    const measured = Form.withMeasure(start, measure);
                    check(measured);
                    for (const first of Form.groupFields(measured, 0, catalog)) {
                        const grouped = Form.withGroup(measured, 0, first, catalog);
                        check(grouped);
                        for (const second of Form.groupFields(grouped, 1, catalog)) {
                            check(Form.withGroup(grouped, 1, second, catalog));
                        }
                    }
                }
            }
        }
        expect(broken).toEqual([]);
        expect(count).toBeGreaterThan(500);
    });

    describe('groups', () => {
        it('offers neither time nor the first field as the second one, and no projects', () => {
            const second = Form.groupFields(base(), 1, catalog);
            expect(second).not.toContain('state');
            expect(second.filter(field => TIME_FIELDS.includes(field))).toEqual([]);
            expect(second).toContain('assignee');
            expect(Form.groupFields(base(), 0, catalog)).toContain('createdAt');
            expect(Form.groupFields(base(), 0, catalog)).not.toContain('project');
        });

        it('offers only as many as the type takes', () => {
            expect(Form.groupFields(base({}, { type: 'pie' }), 1, catalog)).toEqual([]);
            expect(
                Form.groupFields(base({ groupBy: undefined }, { type: 'number' }), 0, catalog)
            ).toEqual([]);
        });

        it('keeps offering a project a block already has', () => {
            const block = base({ groupBy: [{ field: 'project' }] });
            expect(Form.groupFields(block, 0, catalog)).toContain('project');
        });

        it('takes a week for a time and drops the limit that no longer applies', () => {
            const block = Form.withGroup(
                base({ limit: 5, order: 'label' }),
                0,
                'createdAt',
                catalog
            );
            expect(block.query).toEqual({
                entity: 'issue',
                measure: { op: 'count' },
                groupBy: [{ field: 'createdAt', bucket: 'week' }]
            });
            expect(Form.hasLimit(block, catalog)).toBe(false);
            expect(Form.withBucket(block, 'day').query!.groupBy).toEqual([
                { field: 'createdAt', bucket: 'day' }
            ]);
        });

        it('drops the second field when the first one becomes the same, or on request', () => {
            const two = Form.withGroup(base(), 1, 'assignee', catalog);
            expect(Form.withGroup(two, 0, 'assignee', catalog).query!.groupBy).toEqual([
                { field: 'assignee' }
            ]);
            expect(Form.withGroup(two, 1, null, catalog).query!.groupBy).toEqual([
                { field: 'state' }
            ]);
        });
    });

    describe('type', () => {
        const two = base({ groupBy: [{ field: 'state' }, { field: 'assignee' }], limit: 5 });

        it.each<[ReportBlockType, number]>([
            ['pie', 1],
            ['table', 2],
            ['number', 0]
        ])('leaves a %s with %i groups', (type, count) => {
            expect(Form.withType(two, type, catalog).query!.groupBy ?? []).toHaveLength(count);
        });

        it('leaves a number without a list and a limit', () => {
            expect(Form.withType(two, 'number', catalog).query).toEqual({
                entity: 'issue',
                measure: { op: 'count' }
            });
        });

        it('fills the group a type needs', () => {
            const number = base({ groupBy: undefined }, { type: 'number' });
            expect(Form.withType(number, 'bar', catalog).query!.groupBy).toEqual([
                { field: 'state' }
            ]);
            const time = base(
                { entity: 'track', groupBy: undefined },
                { type: 'number', filters: { period: null } }
            );
            expect(Form.withType(time, 'pie', catalog)).toMatchObject({
                filters: { period: null },
                query: { groupBy: [{ field: 'user' }] }
            });
        });

        it('leaves no data behind in a text, nor a text in a chart', () => {
            const text = Form.withType(base({}, { filters: { period: null } }), 'text', catalog);
            expect(text).toEqual({ id: 'a', type: 'text', title: 'A', w: 6, text: '' });

            const chart = Form.withType({ ...text, text: 'Note' }, 'line', catalog);
            expect(chart).toEqual({
                id: 'a',
                type: 'line',
                title: 'A',
                w: 6,
                query: { entity: 'issue', measure: { op: 'count' }, groupBy: [{ field: 'state' }] }
            });
        });
    });

    describe('entity', () => {
        const change = (block: ReportBlock, entity: ReportEntity) =>
            Form.withEntity(block, entity, catalog, FILTERS);

        it('keeps what the new one knows and drops the rest', () => {
            const block = base(
                {
                    entity: 'track',
                    measure: { op: 'sum', field: 'tracked' },
                    groupBy: [{ field: 'user' }],
                    where: { states: ['New'], users: [1], startAt: { within: '7d' } }
                },
                { filters: { period: 'startAt', people: 'assignee' } }
            );
            expect(change(block, 'issue')).toMatchObject({
                filters: { people: 'assignee' },
                query: {
                    entity: 'issue',
                    measure: { op: 'sum', field: 'tracked' },
                    groupBy: [{ field: 'state' }],
                    where: { states: ['New'] }
                }
            });
            expect(change(block, 'issue').query!.where).not.toHaveProperty('users');
        });

        it('counts when the measure is not known', () => {
            const block = base({ measure: { op: 'sum', field: 'points' } });
            expect(change(block, 'track').query!.measure).toEqual({ op: 'count' });
        });

        it('keeps a switched off filter', () => {
            const block = base({}, { filters: { period: null } });
            expect(change(block, 'track').filters).toEqual({ period: null });
        });
    });

    describe('limit and order', () => {
        it('are not written while they are the usual ones', () => {
            const limited = Form.withOrder(Form.withLimit(base(), 5, catalog), 'label', catalog);
            expect(limited.query).toMatchObject({ limit: 5, order: 'label' });
            const usual = Form.withOrder(Form.withLimit(limited, 20, catalog), 'value', catalog);
            expect(usual).toEqual(base());
        });

        it.each([0, 101, 2.5, NaN])('refuses a limit of %d', limit => {
            expect(Form.errors(Form.withLimit(base(), limit, catalog), catalog)).toEqual(['limit']);
        });
    });

    describe('conditions', () => {
        it('offers each once, without projects and keys it does not understand', () => {
            const issue = catalog.entities[0];
            const newer = {
                ...catalog,
                entities: [
                    {
                        ...issue,
                        where: [
                            ...issue.where,
                            { key: 'moods', kind: 'names' as const, isNullable: true }
                        ]
                    }
                ]
            };
            const block = base({ where: { states: ['New'], moods: ['Good'] } });
            const offered = Form.newConditions(block, newer).map(({ key }) => key);
            expect(offered).toContain('sprints');
            for (const key of ['states', 'projects', 'moods']) {
                expect(offered).not.toContain(key);
            }
            expect(Form.withCondition(block, 'tags', ['x']).query!.where).toEqual({
                states: ['New'],
                moods: ['Good'],
                tags: ['x']
            });
        });

        it.each([
            ['names', 'states', []],
            ['a flag', 'isOpen', true],
            ['a period', 'createdAt', { within: '30d' }]
        ])('starts %s with a value of its kind', (_, key, value) => {
            const condition = Form.newConditions(base(), catalog).find(known => known.key === key)!;
            expect(Form.startValue(condition.kind)).toEqual(value);
        });

        it('leaves no empty conditions after the last one is removed', () => {
            const block = Form.withCondition(base(), 'isOpen', true);
            expect(Form.withCondition(block, 'isOpen', undefined)).toEqual(base());
        });

        it.each([
            ['no value', []],
            ['no period', null],
            ['too many values', Array.from({ length: 101 }, (_, index) => `s${index}`)]
        ])('refuses %s', (_, value) => {
            const block = Form.withCondition(base(), 'states', value);
            expect(Form.errors(block, catalog)).toEqual(['where']);
            expect(Form.isQueryValid(block, catalog)).toBe(false);
        });
    });

    describe('exceptions', () => {
        it('offers the other fields of the filter for the entity', () => {
            const [period, people] = Form.exceptions(base(), FILTERS, catalog);
            expect(period).toEqual({
                filter: FILTERS[0],
                value: undefined,
                isApplied: true,
                canSwitchOff: true,
                fields: ['updatedAt', 'closedAt']
            });
            expect(people.fields).toEqual(['author']);
        });

        it('says that a filter without a field for the entity does not apply', () => {
            const [, people] = Form.exceptions(base({ entity: 'track' }), FILTERS, catalog);
            expect(people).toMatchObject({
                isApplied: false,
                canSwitchOff: false,
                fields: ['assignee', 'author', 'user']
            });
        });

        it('writes null to switch a filter off and no key to follow it', () => {
            const off = Form.withException(base(), 'period', null);
            expect(off.filters).toEqual({ period: null });
            expect(Form.withException(off, 'period', undefined)).toEqual(base());
        });
    });

    describe('validity', () => {
        it('needs a title of at most 100 characters, but not in a text', () => {
            expect(isValid(base())).toBe(true);
            expect(Form.errors(base({}, { title: ' ' }), catalog)).toEqual(['title']);
            expect(Form.errors(base({}, { title: 'x'.repeat(101) }), catalog)).toEqual(['title']);
            expect(isValid({ id: 't', type: 'text', w: 4, text: 'Note' })).toBe(true);
        });

        it('computes data without a title', () => {
            expect(Form.isQueryValid(base({}, { title: '' }), catalog)).toBe(true);
        });

        it('limits a text to 500 characters', () => {
            const text = (length: number): ReportBlock => ({
                id: 't',
                type: 'text',
                w: 4,
                text: '😀'.repeat(length)
            });
            expect(isValid(text(500))).toBe(true);
            expect(Form.errors(text(501), catalog)).toEqual(['text']);
        });
    });

    it('trims the title and leaves the blocks of the common content as they are', () => {
        expect(Form.toBlock(base({}, { title: ' A ' }))).toEqual(base());
        expect(Form.toBlock({ id: 't', type: 'text', w: 4, title: ' ', text: 'x' })).toEqual({
            id: 't',
            type: 'text',
            w: 4,
            text: 'x'
        });
        const { blocks } = ReportStarterConverter.toDefinition(key => key);
        const project = base({ groupBy: [{ field: 'project' }], where: { projects: [3] } });
        for (const block of [...blocks, project]) {
            expect(Form.toBlock(block)).toEqual(block);
            expect(isValid(block)).toBe(true);
        }
    });
});
