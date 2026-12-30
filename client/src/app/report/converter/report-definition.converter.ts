import isEqual from 'lodash-es/isEqual';
import {
    ReportBlock,
    ReportCatalog,
    ReportDefinition,
    ReportFilter,
    ReportFilterValue,
    ReportFilterValues,
    ReportResult
} from '../model/report.model';
import { ReportFilterConverter } from './report-filter.converter';

/** Changes of a definition; the given one always stays as it was. */
export abstract class ReportDefinitionConverter {
    /** Replaces the block with the same id, or adds the block to the end. */
    public static withBlock(definition: ReportDefinition, block: ReportBlock): ReportDefinition {
        const isKnown = definition.blocks.some(({ id }) => id === block.id);
        const blocks = isKnown
            ? definition.blocks.map(known => (known.id === block.id ? block : known))
            : [...definition.blocks, block];
        return { ...definition, blocks };
    }

    public static withoutBlock(definition: ReportDefinition, id: string): ReportDefinition {
        return { ...definition, blocks: definition.blocks.filter(block => block.id !== id) };
    }

    public static moveBlock(
        definition: ReportDefinition,
        from: number,
        to: number
    ): ReportDefinition {
        if (to < 0 || to >= definition.blocks.length) {
            return definition;
        }
        const blocks = [...definition.blocks];
        blocks.splice(to, 0, ...blocks.splice(from, 1));
        return { ...definition, blocks };
    }

    /** Drops what a change of a block or a filter left without a meaning. */
    public static toValid(definition: ReportDefinition, catalog: ReportCatalog): ReportDefinition {
        const blocks = definition.blocks.map(block =>
            ReportDefinitionConverter.withValidExceptions(block, definition.filters, catalog)
        );
        const next = { ...definition, blocks };
        const filters = definition.filters.map(filter => {
            const { default: fallback, ...rest } = filter;
            const value = ReportDefinitionConverter.toValidValue(next, filter, fallback ?? null);
            return value === null ? rest : { ...rest, default: value };
        });
        return { ...next, filters };
    }

    /** The chosen values without those of deleted filters. */
    public static toValidValues(
        definition: ReportDefinition,
        values: ReportFilterValues
    ): ReportFilterValues {
        const valid = definition.filters
            .filter(({ id }) => id in values)
            .map(filter => {
                const value = values[filter.id];
                const next = ReportDefinitionConverter.toValidValue(definition, filter, value);
                return { id: filter.id, value: next, isLost: next === null && value !== null };
            });
        return Object.fromEntries(
            valid.filter(({ isLost }) => !isLost).map(({ id, value }) => [id, value])
        );
    }

    public static isSame(a: ReportDefinition, b: ReportDefinition): boolean {
        return isEqual(a, b);
    }

    /** Whether both definitions ask the server for the same data. */
    public static isSameData(a: ReportDefinition, b: ReportDefinition): boolean {
        return isEqual(ReportDefinitionConverter.dataOf(a), ReportDefinitionConverter.dataOf(b));
    }

    /** The results that still belong to their blocks. */
    public static keepResults(
        results: ReportResult[],
        previous: ReportDefinition,
        next: ReportDefinition
    ): ReportResult[] {
        const before = ReportDefinitionConverter.blockData(previous);
        const after = ReportDefinitionConverter.blockData(next);
        return results.filter(({ id }) => id in after && isEqual(before[id], after[id]));
    }

    private static dataOf(definition: ReportDefinition): unknown {
        return {
            blocks: ReportDefinitionConverter.blockData(definition),
            filters: Object.fromEntries(definition.filters.map(filter => [filter.id, filter]))
        };
    }

    private static blockData({ blocks }: ReportDefinition): Record<string, unknown> {
        return Object.fromEntries(
            blocks
                .filter(({ type }) => type !== 'text')
                .map(({ id, type, query, filters }) => [
                    id,
                    { type, query, filters: filters ?? {} }
                ])
        );
    }

    private static withValidExceptions(
        block: ReportBlock,
        filters: ReportFilter[],
        { controls }: ReportCatalog
    ): ReportBlock {
        const { filters: exceptions, ...rest } = block;
        const entity = block.query?.entity;
        const valid = Object.entries(exceptions ?? {}).filter(([id, field]) => {
            const control = filters.find(filter => filter.id === id)?.control;
            const targets = controls.find(({ name }) => name === control)?.targets;
            return !!targets && !!entity && (field === null || targets[entity].includes(field));
        });
        return valid.length > 0 ? { ...rest, filters: Object.fromEntries(valid) } : rest;
    }

    private static toValidValue(
        definition: ReportDefinition,
        filter: ReportFilter,
        value: ReportFilterValue | null
    ): ReportFilterValue | null {
        if (!Array.isArray(value) || ReportFilterConverter.isNullable(definition, filter)) {
            return value;
        }
        const list = value.filter(item => item !== null);
        return list.length > 0 ? list : null;
    }
}
