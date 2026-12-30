import omit from 'lodash-es/omit';
import { REPORT_CONDITION } from '../constants/report-condition';
import {
    ReportBlock,
    ReportBlockType,
    ReportBucket,
    ReportCatalog,
    ReportCatalogEntity,
    ReportCatalogMeasure,
    ReportCatalogWhere,
    ReportEntity,
    ReportFilter,
    ReportGroup,
    ReportOrder,
    ReportPeriod,
    ReportQuery,
    ReportValueKind
} from '../model/report.model';

const MAX_TITLE_LENGTH = 100;
const NEW_BLOCK_WIDTH = 6;
const DEFAULT_BUCKET: ReportBucket = 'week';
const PROJECT_FIELD = 'project';

export type ReportBlockError = 'title' | 'text' | 'limit' | 'where';

/** How a filter of the report reaches one block. */
export interface ReportBlockException {
    filter: ReportFilter;
    /** Another field, `null` for switched off, `undefined` when the block follows the filter. */
    value: string | null | undefined;
    /** Whether the filter reaches the block without an exception. */
    isApplied: boolean;
    canSwitchOff: boolean;
    /** The other fields the filter can use in the block. */
    fields: string[];
}

/** Changes of one block that never leave it with parts that do not fit together. */
export abstract class ReportBlockFormConverter {
    public static create(catalog: ReportCatalog, id: string): ReportBlock {
        return {
            id,
            type: 'bar',
            title: '',
            w: NEW_BLOCK_WIDTH,
            query: ReportBlockFormConverter.toQuery(
                { entity: 'issue', measure: { op: 'count' } },
                'bar',
                catalog
            )
        };
    }

    public static withType(
        block: ReportBlock,
        type: ReportBlockType,
        catalog: ReportCatalog
    ): ReportBlock {
        const { text, query, filters, ...rest } = block;
        if (!ReportBlockFormConverter.kindOf(type, catalog)?.hasQuery) {
            return { ...rest, type, text: text ?? '' };
        }
        const start: ReportQuery = query ?? { entity: 'issue', measure: { op: 'count' } };
        return {
            ...rest,
            type,
            ...(filters && { filters }),
            query: ReportBlockFormConverter.toQuery(start, type, catalog)
        };
    }

    /** Keeps everything the other entity knows too. */
    public static withEntity(
        block: ReportBlock,
        entity: ReportEntity,
        catalog: ReportCatalog,
        filters: ReportFilter[]
    ): ReportBlock {
        const { query } = block;
        const known = ReportBlockFormConverter.entityOf(entity, catalog);
        if (!query || !known) {
            return block;
        }
        const hasMeasure = known.measures.some(
            ({ op, field }) => op === query.measure.op && field === query.measure.field
        );
        const where = Object.entries(query.where ?? {}).filter(([key]) =>
            known.where.some(condition => condition.key === key)
        );
        const next: ReportQuery = {
            ...query,
            entity,
            measure: hasMeasure ? query.measure : { op: 'count' },
            groupBy: (query.groupBy ?? []).filter(({ field }) =>
                known.fields.some(({ name }) => name === field)
            ),
            where: Object.fromEntries(where)
        };
        const exceptions = Object.entries(block.filters ?? {}).filter(([id, field]) => {
            const control = filters.find(filter => filter.id === id)?.control;
            return (
                field === null ||
                ReportBlockFormConverter.targetsOf(control, entity, catalog).includes(field)
            );
        });
        return ReportBlockFormConverter.withExceptions(
            { ...block, query: ReportBlockFormConverter.toQuery(next, block.type, catalog) },
            Object.fromEntries(exceptions)
        );
    }

    public static withMeasure(
        block: ReportBlock,
        { op, field }: Pick<ReportCatalogMeasure, 'op' | 'field'>
    ): ReportBlock {
        return ReportBlockFormConverter.patch(block, { measure: field ? { op, field } : { op } });
    }

    /** The fields the block can be split by; a time only as the first one. */
    public static groupFields(
        { type, query }: ReportBlock,
        index: number,
        catalog: ReportCatalog
    ): string[] {
        const kind = ReportBlockFormConverter.kindOf(type, catalog);
        if (!query || !kind || index >= kind.maxGroups) {
            return [];
        }
        const groups = query.groupBy ?? [];
        const before = groups.slice(0, index).map(({ field }) => field);
        return (ReportBlockFormConverter.entityOf(query.entity, catalog)?.fields ?? [])
            .filter(({ buckets }) => index === 0 || !buckets)
            .map(({ name }) => name)
            .filter(name => !before.includes(name))
            .filter(name => name !== PROJECT_FIELD || groups[index]?.field === name);
    }

    /** `null` removes the field. */
    public static withGroup(
        block: ReportBlock,
        index: number,
        field: string | null,
        catalog: ReportCatalog
    ): ReportBlock {
        const { query } = block;
        if (!query) {
            return block;
        }
        const groups = [...(query.groupBy ?? [])];
        if (field === null) {
            groups.splice(index, 1);
        } else if (groups[index]?.field !== field) {
            const isTime = ReportBlockFormConverter.isTime(query.entity, field, catalog);
            groups[index] = isTime ? { field, bucket: DEFAULT_BUCKET } : { field };
        }
        const groupBy = groups.filter(
            (group, position) => groups.findIndex(other => other.field === group.field) === position
        );
        return {
            ...block,
            query: ReportBlockFormConverter.toQuery({ ...query, groupBy }, block.type, catalog)
        };
    }

    public static withBucket(block: ReportBlock, bucket: ReportBucket): ReportBlock {
        const [first, ...rest] = block.query?.groupBy ?? [];
        return first
            ? ReportBlockFormConverter.patch(block, { groupBy: [{ ...first, bucket }, ...rest] })
            : block;
    }

    /** A time shows every step, so only other fields have a limit and an order. */
    public static hasLimit({ query }: ReportBlock, catalog: ReportCatalog): boolean {
        return !!query && ReportBlockFormConverter.isLimited(query, catalog);
    }

    public static withLimit(
        block: ReportBlock,
        limit: number,
        { limits }: ReportCatalog
    ): ReportBlock {
        const isUsual = limit === limits.defaultGroups;
        return ReportBlockFormConverter.patch(block, { limit: isUsual ? undefined : limit });
    }

    public static withOrder(
        block: ReportBlock,
        order: ReportOrder,
        { orders }: ReportCatalog
    ): ReportBlock {
        const isUsual = order === orders[0];
        return ReportBlockFormConverter.patch(block, { order: isUsual ? undefined : order });
    }

    /** The conditions that can still be added. */
    public static newConditions(
        { query }: ReportBlock,
        catalog: ReportCatalog
    ): ReportCatalogWhere[] {
        const entity = query && ReportBlockFormConverter.entityOf(query.entity, catalog);
        return (entity?.where ?? []).filter(
            ({ key, kind }) =>
                kind !== 'projects' && key in REPORT_CONDITION && !(key in (query?.where ?? {}))
        );
    }

    /** `undefined` removes the condition. */
    public static withCondition(block: ReportBlock, key: string, value: unknown): ReportBlock {
        const others = omit(block.query?.where ?? {}, key);
        const where =
            value === undefined ? others : { ...(block.query?.where ?? {}), [key]: value };
        return ReportBlockFormConverter.patch(block, {
            where: Object.keys(where).length > 0 ? where : undefined
        });
    }

    public static startValue(kind: ReportValueKind): unknown {
        switch (kind) {
            case 'flag':
                return true;
            case 'period':
                return { within: '30d' };
            default:
                return [];
        }
    }

    public static exceptions(
        { query, filters: exceptions }: ReportBlock,
        filters: ReportFilter[],
        catalog: ReportCatalog
    ): ReportBlockException[] {
        if (!query) {
            return [];
        }
        return filters.map(filter => {
            const value = exceptions?.[filter.id];
            const target = filter.targets[query.entity];
            const fields = ReportBlockFormConverter.targetsOf(
                filter.control,
                query.entity,
                catalog
            ).filter(
                field => field === value || (field !== target && filter.control !== 'projects')
            );
            return {
                filter,
                value,
                isApplied: !!target,
                canSwitchOff: !!target || value === null,
                fields
            };
        });
    }

    /** `null` switches the filter off for the block, `undefined` lets the block follow it. */
    public static withException(
        block: ReportBlock,
        id: string,
        value: string | null | undefined
    ): ReportBlock {
        const others = omit(block.filters ?? {}, id);
        return ReportBlockFormConverter.withExceptions(
            block,
            value === undefined ? others : { ...block.filters, [id]: value }
        );
    }

    /** A condition the catalog does not know is left to the server. */
    public static isConditionValid(
        key: string,
        value: unknown,
        { query }: ReportBlock,
        catalog: ReportCatalog
    ): boolean {
        const entity = query && ReportBlockFormConverter.entityOf(query.entity, catalog);
        switch (entity?.where.find(condition => condition.key === key)?.kind) {
            case undefined:
                return true;
            case 'flag':
                return typeof value === 'boolean';
            case 'period': {
                const { from, to, within } = (value ?? {}) as ReportPeriod;
                return !!(from ?? to ?? within);
            }
            default:
                return (
                    Array.isArray(value) &&
                    value.length > 0 &&
                    value.length <= catalog.limits.values
                );
        }
    }

    /** What keeps the block from being applied. */
    public static errors(block: ReportBlock, catalog: ReportCatalog): ReportBlockError[] {
        const { title, text, query } = block;
        const { limits } = catalog;
        const name = title?.trim() ?? '';
        const limit = query?.limit;
        const rules: [ReportBlockError, boolean][] = [
            ['title', (!!name || !query) && [...name].length <= MAX_TITLE_LENGTH],
            ['text', [...(text ?? '')].length <= limits.textLength],
            [
                'limit',
                limit === undefined ||
                    (Number.isInteger(limit) && limit >= 1 && limit <= limits.groups)
            ],
            [
                'where',
                Object.entries(query?.where ?? {}).every(([key, value]) =>
                    ReportBlockFormConverter.isConditionValid(key, value, block, catalog)
                )
            ]
        ];
        return rules.filter(([, isKept]) => !isKept).map(([error]) => error);
    }

    /** Whether the server can compute the block; a title is not needed for that. */
    public static isQueryValid(block: ReportBlock, catalog: ReportCatalog): boolean {
        return (
            !!block.query &&
            !ReportBlockFormConverter.errors(block, catalog).some(error => error !== 'title')
        );
    }

    /** The block as it is written to the definition. */
    public static toBlock(block: ReportBlock): ReportBlock {
        const title = block.title?.trim();
        return title ? { ...block, title } : omit(block, 'title');
    }

    /** Fits the groups to the type and leaves out what does not apply. */
    private static toQuery(
        query: ReportQuery,
        type: ReportBlockType,
        catalog: ReportCatalog
    ): ReportQuery {
        const { groupBy, where, limit, order, ...rest } = query;
        const kind = ReportBlockFormConverter.kindOf(type, catalog);
        const groups = (groupBy ?? []).slice(0, kind?.maxGroups ?? 0);
        if (groups.length < (kind?.minGroups ?? 0)) {
            groups.push(...ReportBlockFormConverter.defaultGroup(query.entity, catalog));
        }
        const next: ReportQuery = {
            ...rest,
            ...(groups.length > 0 && { groupBy: groups }),
            ...(where && Object.keys(where).length > 0 && { where })
        };
        return ReportBlockFormConverter.isLimited(next, catalog)
            ? {
                  ...next,
                  ...(limit !== undefined && { limit }),
                  ...(order !== undefined && { order })
              }
            : next;
    }

    private static defaultGroup(entity: ReportEntity, catalog: ReportCatalog): ReportGroup[] {
        const field = ReportBlockFormConverter.entityOf(entity, catalog)?.fields.find(
            ({ name, buckets }) => name !== PROJECT_FIELD && !buckets
        );
        return field ? [{ field: field.name }] : [];
    }

    private static patch(block: ReportBlock, change: Partial<ReportQuery>): ReportBlock {
        if (!block.query) {
            return block;
        }
        const cleared = Object.entries(change)
            .filter(([, value]) => value === undefined)
            .map(([key]) => key as 'limit' | 'order' | 'where');
        return { ...block, query: omit({ ...block.query, ...change }, cleared) };
    }

    private static withExceptions(
        block: ReportBlock,
        filters: Record<string, string | null>
    ): ReportBlock {
        return Object.keys(filters).length > 0 ? { ...block, filters } : omit(block, 'filters');
    }

    private static isLimited({ entity, groupBy }: ReportQuery, catalog: ReportCatalog): boolean {
        return (
            !!groupBy?.[0] && !ReportBlockFormConverter.isTime(entity, groupBy[0].field, catalog)
        );
    }

    private static isTime(entity: ReportEntity, name: string, catalog: ReportCatalog): boolean {
        const fields = ReportBlockFormConverter.entityOf(entity, catalog)?.fields;
        return !!fields?.find(field => field.name === name)?.buckets;
    }

    private static targetsOf(
        control: string | undefined,
        entity: ReportEntity,
        { controls }: ReportCatalog
    ): string[] {
        return controls.find(({ name }) => name === control)?.targets[entity] ?? [];
    }

    private static kindOf(
        type: ReportBlockType,
        { blocks }: ReportCatalog
    ): ReportCatalog['blocks'][number] | undefined {
        return blocks.find(kind => kind.type === type);
    }

    private static entityOf(
        entity: ReportEntity,
        { entities }: ReportCatalog
    ): ReportCatalogEntity | undefined {
        return entities.find(({ name }) => name === entity);
    }
}
