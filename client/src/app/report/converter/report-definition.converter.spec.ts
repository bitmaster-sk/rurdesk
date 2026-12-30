import { ReportFixture } from 'src/testing/report.fixture';
import { describe, expect, it } from 'vitest';
import { ReportBlock, ReportDefinition, ReportFilter } from '../model/report.model';
import { ReportDefinitionConverter } from './report-definition.converter';

const { catalog } = ReportFixture;
const COUNT = { entity: 'issue' as const, measure: { op: 'count' as const } };
const TIME = { entity: 'track' as const, measure: { op: 'count' as const } };

const block = (id: string, over: Partial<ReportBlock> = {}): ReportBlock => ({
    id,
    type: 'number',
    title: id,
    w: 4,
    query: COUNT,
    ...over
});
const PEOPLE: ReportFilter = { id: 'people', control: 'users', targets: { track: 'user' } };
const definition = (
    blocks: ReportBlock[],
    filters: ReportFilter[] = [PEOPLE]
): ReportDefinition => ({ v: 1, filters, blocks });
const ids = ({ blocks }: ReportDefinition) => blocks.map(({ id }) => id);

describe('ReportDefinitionConverter', () => {
    describe('blocks', () => {
        const three = definition([block('a'), block('b'), block('c')]);

        it('adds a new block to the end and replaces a known one in place', () => {
            expect(ids(ReportDefinitionConverter.withBlock(three, block('d')))).toEqual([
                'a',
                'b',
                'c',
                'd'
            ]);
            const changed = ReportDefinitionConverter.withBlock(three, block('b', { w: 12 }));
            expect(changed.blocks.map(({ w }) => w)).toEqual([4, 12, 4]);
        });

        it('removes and moves a block without changing the given definition', () => {
            expect(ids(ReportDefinitionConverter.withoutBlock(three, 'b'))).toEqual(['a', 'c']);
            expect(ids(ReportDefinitionConverter.moveBlock(three, 0, 2))).toEqual(['b', 'c', 'a']);
            expect(ids(three)).toEqual(['a', 'b', 'c']);
        });

        it('leaves the order alone when there is nowhere to move', () => {
            expect(ids(ReportDefinitionConverter.moveBlock(three, 0, -1))).toEqual(['a', 'b', 'c']);
            expect(ids(ReportDefinitionConverter.moveBlock(three, 2, 3))).toEqual(['a', 'b', 'c']);
        });
    });

    describe('toValid', () => {
        const valid = (raw: ReportDefinition) => ReportDefinitionConverter.toValid(raw, catalog);

        it('drops the exceptions of a deleted filter', () => {
            const { blocks } = valid(
                definition([block('a', { filters: { gone: null, people: null } })])
            );
            expect(blocks[0].filters).toEqual({ people: null });
        });

        it('leaves no empty exceptions behind', () => {
            const { blocks } = valid(definition([block('a', { filters: { gone: null } })]));
            expect(blocks[0]).not.toHaveProperty('filters');
        });

        it('drops an exception to a field the entity of the block does not have', () => {
            const { blocks } = valid(
                definition([
                    block('a', { filters: { people: 'user' } }),
                    block('b', { filters: { people: 'user' }, query: TIME })
                ])
            );
            expect(blocks.map(({ filters }) => filters)).toEqual([undefined, { people: 'user' }]);
        });

        it('keeps "no assignee" only while something targets the assignee', () => {
            const people = { ...PEOPLE, default: [null, 1] };
            const targeted = definition(
                [block('a', { filters: { people: 'assignee' } })],
                [people]
            );
            expect(valid(targeted).filters[0].default).toEqual([null, 1]);
            expect(valid(definition([block('a')], [people])).filters[0].default).toEqual([1]);
        });

        it('drops a default that has no value left', () => {
            const people = { ...PEOPLE, default: [null] };
            expect(valid(definition([], [people])).filters[0]).not.toHaveProperty('default');
        });

        it('keeps the project parts the editor does not offer', () => {
            const projects: ReportFilter = {
                id: 'projects',
                control: 'projects',
                targets: { issue: 'project' },
                default: [3]
            };
            const raw = definition(
                [
                    block('a', {
                        type: 'bar',
                        filters: { projects: 'project' },
                        query: {
                            ...COUNT,
                            groupBy: [{ field: 'project' }],
                            where: { projects: [3] }
                        }
                    })
                ],
                [projects]
            );
            expect(valid(raw)).toEqual(raw);
        });
    });

    describe('toValidValues', () => {
        const clean = (raw: ReportDefinition, values: object) =>
            ReportDefinitionConverter.toValidValues(raw, values as Record<string, null>);

        it('drops the values of deleted filters and keeps a lifted filter', () => {
            expect(clean(definition([]), { gone: [1], people: null })).toEqual({ people: null });
        });

        it('drops "no assignee" together with a list that ends up empty', () => {
            expect(clean(definition([]), { people: [null, 1] })).toEqual({ people: [1] });
            expect(clean(definition([]), { people: [null] })).toEqual({});
            const targeted = definition([block('a', { filters: { people: 'assignee' } })]);
            expect(clean(targeted, { people: [null] })).toEqual({ people: [null] });
        });
    });

    describe('changes', () => {
        const STATES: ReportFilter = { id: 's', control: 'states', targets: { issue: 'state' } };
        const base = definition([block('a'), block('b')], [PEOPLE, STATES]);
        const same = (next: ReportDefinition) => ReportDefinitionConverter.isSameData(base, next);
        const changed = (blocks: ReportBlock[]) => definition(blocks, base.filters);
        const withA = (over: Partial<ReportBlock>) => changed([block('a', over), block('b')]);

        it.each([
            ['a move', changed([block('b'), block('a')])],
            ['a width', withA({ w: 12 })],
            ['a title', withA({ title: 'Other' })],
            ['a text block', changed([...base.blocks, { id: 't', type: 'text', w: 4 }])],
            ['the order of the filters', definition(base.blocks, [...base.filters].reverse())]
        ])('does not take %s for a change of the data', (_, next) => {
            expect(same(next)).toBe(true);
        });

        it.each([
            ['a type', withA({ type: 'table' })],
            ['a query', withA({ query: TIME })],
            ['an exception', withA({ filters: { people: null } })],
            ['a new block', changed([...base.blocks, block('c')])],
            ['a removed block', changed([block('a')])],
            ['a filter', definition(base.blocks, [{ ...PEOPLE, default: [1] }, STATES])],
            ['a removed filter', definition(base.blocks, [PEOPLE])]
        ])('takes %s for a change of the data', (_, next) => {
            expect(same(next)).toBe(false);
        });

        it('ignores the order of keys', () => {
            const [first, ...rest] = base.blocks;
            const reordered = Object.fromEntries(Object.entries(first).reverse()) as unknown;
            expect(
                ReportDefinitionConverter.isSame(base, {
                    blocks: [reordered as ReportBlock, ...rest],
                    filters: base.filters,
                    v: 1
                })
            ).toBe(true);
            expect(ReportDefinitionConverter.isSame(base, withA({ w: 12 }))).toBe(false);
        });

        it('keeps only the results of blocks that ask for the same', () => {
            const results = [ReportFixture.number('a', 1), ReportFixture.number('b', 2)];
            const kept = ReportDefinitionConverter.keepResults(
                results,
                base,
                withA({ type: 'table' })
            );
            expect(kept.map(({ id }) => id)).toEqual(['b']);
        });
    });
});
