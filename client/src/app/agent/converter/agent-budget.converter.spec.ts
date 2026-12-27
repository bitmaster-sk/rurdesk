import { UiMeterLevel } from '../../ui/components/meter/meter-level';
import { AgentBudgetSource } from '../entity/agent-budget.entity';
import { AgentBudgetConverter } from './agent-budget.converter';

describe('AgentBudgetConverter.toView', () => {
    function view(source: Partial<AgentBudgetSource>) {
        return AgentBudgetConverter.toView({
            spent: 1.24,
            cap: null,
            isAlways: false,
            isEstimated: false,
            ...source
        });
    }

    it('shows only the amount without a cap when asked to show always', () => {
        expect(view({ isAlways: true })).toEqual({
            text: '$1.24',
            percent: null,
            level: UiMeterLevel.Normal
        });
        expect(view({})).toBeNull();
    });

    it('shows spending below 80 % only when asked to show always', () => {
        expect(view({ cap: 5 })).toBeNull();
        expect(view({ cap: 5, isAlways: true })).toEqual({
            text: '$1.24 / $5.00',
            percent: 24.8,
            level: UiMeterLevel.Normal
        });
    });

    it.each([false, true])('shows spending from 80 % up (always: %s)', isAlways => {
        expect(view({ spent: 4, cap: 5, isAlways })).toEqual({
            text: '$4.00 / $5.00',
            percent: 80,
            level: UiMeterLevel.Warn
        });
        expect(view({ spent: 5, cap: 5, isAlways })?.level).toBe(UiMeterLevel.Bad);
        expect(view({ spent: 7, cap: 5, isAlways })?.level).toBe(UiMeterLevel.Bad);
    });

    it('does not round 79.6 % up to a warning', () => {
        expect(view({ spent: 79.6, cap: 100 })).toBeNull();
        expect(view({ spent: 79.6, cap: 100, isAlways: true })?.level).toBe(UiMeterLevel.Normal);
    });

    it('warns at exactly 80 % of a cap that has no exact binary form', () => {
        expect(view({ spent: 0.08, cap: 0.1 })?.level).toBe(UiMeterLevel.Warn);
    });

    it.each([0, 1.5])('counts a zero cap as used up with %s spent', spent => {
        const used = view({ spent, cap: 0 });
        expect(used?.percent).toBe(100);
        expect(used?.level).toBe(UiMeterLevel.Bad);
    });

    it('shows a dash for an unknown amount only when asked to show always', () => {
        const dash = { text: '—', percent: null, level: UiMeterLevel.Normal };
        expect(view({ spent: null, isAlways: true })).toEqual(dash);
        expect(view({ spent: null, cap: 5, isAlways: true })).toEqual(dash);
        expect(view({ spent: null })).toBeNull();
        expect(view({ spent: null, cap: 5 })).toBeNull();
    });

    it.each([
        [0, '$0.00'],
        [0.004, '<$0.01'],
        [0.01, '$0.01'],
        [2000, '$2,000.00']
    ])('formats %s as %s', (spent, text) => {
        expect(view({ spent, isAlways: true })?.text).toBe(text);
    });

    it('marks an estimated amount', () => {
        expect(view({ isAlways: true, isEstimated: true })?.text).toBe('≈ $1.24');
        expect(view({ spent: 4, cap: 5, isEstimated: true })?.text).toBe('≈ $4.00 / $5.00');
    });
});
