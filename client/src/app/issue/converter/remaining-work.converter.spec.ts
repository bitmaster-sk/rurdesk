import { describe, expect, it } from 'vitest';
import { Fixtures } from 'src/testing/fixtures';
import { RemainingWorkConverter } from './remaining-work.converter';

describe('RemainingWorkConverter', () => {
    it('names the new subtask after the parent, within the title limit', () => {
        expect(RemainingWorkConverter.toDto('Development', 'remaining work')).toEqual({
            title: 'Development – remaining work',
            description: 'remaining work'
        });
        expect(RemainingWorkConverter.toDto('x'.repeat(100), 'rest').title).toHaveLength(100);
    });

    const parent = Fixtures.issue({ estimated: 7200, isSummary: false });
    const child = Fixtures.issue({ scheduledAt: new Date() });
    it.each([
        ['a scheduled subtask under an estimated task', parent, child, true],
        ['an unscheduled subtask', parent, { ...child, scheduledAt: null }, false],
        ['a parent that is a summary already', { ...parent, isSummary: true }, child, false],
        ['a parent without an estimate', { ...parent, estimated: 0 }, child, false]
    ])('asks about the estimate for %s', (_, p, c, isAsked) => {
        expect(RemainingWorkConverter.isAsked(p, c)).toBe(isAsked);
    });
});
