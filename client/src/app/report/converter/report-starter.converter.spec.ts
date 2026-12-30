import en from 'src/assets/i18n/en.json';
import { describe, expect, it } from 'vitest';
import { ReportStarterConverter } from './report-starter.converter';

describe('ReportStarterConverter', () => {
    const translate = (key: string): string =>
        key.split('.').reduce<unknown>((node, part) => (node as never)[part], en) as string;
    const definition = ReportStarterConverter.toDefinition(translate);

    it('gives every block a translated title', () => {
        expect(definition.blocks.map(block => [block.type, block.w, block.title])).toEqual([
            ['number', 4, 'Open tasks'],
            ['number', 4, 'Tracked time'],
            ['number', 4, 'New tasks'],
            ['bar', 6, 'Open tasks by status'],
            ['pie', 6, 'Open tasks by severity'],
            ['line', 12, 'New tasks by week'],
            ['table', 12, 'Tracked time by person']
        ]);
    });

    it('filters by the last 30 days and by people', () => {
        expect(definition.filters).toEqual([
            {
                id: 'period',
                control: 'dateRange',
                targets: { issue: 'createdAt', track: 'startAt' },
                default: { within: '30d' }
            },
            { id: 'people', control: 'users', targets: { issue: 'assignee', track: 'user' } }
        ]);
    });

    it('keeps the counts of open tasks out of the period', () => {
        const withoutPeriod = definition.blocks.filter(block => block.filters?.['period'] === null);
        expect(withoutPeriod.map(block => block.id)).toEqual(['open', 'by-status', 'by-severity']);
        expect(withoutPeriod.every(block => block.query?.where?.['isOpen'] === true)).toBe(true);
    });
});
