import { UiMeterLevel, UiMeterLevels } from '../../ui/components/meter/meter-level';
import { AgentBudgetSource, AgentBudgetView } from '../entity/agent-budget.entity';

const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export abstract class AgentBudgetConverter {
    /** Null when the spending needs no attention and nothing asks to show it always. */
    public static toView(source: AgentBudgetSource): AgentBudgetView | null {
        const { spent, cap, isAlways } = source;
        if (spent === null) {
            return isAlways ? { text: '—', percent: null, level: UiMeterLevel.Normal } : null;
        }
        const amount = `${source.isEstimated ? '≈ ' : ''}${AgentBudgetConverter.toUsd(spent)}`;
        if (cap === null) {
            return isAlways ? { text: amount, percent: null, level: UiMeterLevel.Normal } : null;
        }
        const percent = AgentBudgetConverter.toPercent(spent, cap);
        const level = UiMeterLevels.fromPercent(percent);
        if (level === UiMeterLevel.Normal && !isAlways) {
            return null;
        }
        return { text: `${amount} / ${AgentBudgetConverter.toUsd(cap)}`, percent, level };
    }

    private static toPercent(spent: number, cap: number): number {
        if (cap === 0) {
            return 100;
        }
        // Drops the binary error of the division: 0.08 of 0.1 is 80 %, not 79.99….
        return Number(((spent / cap) * 100).toFixed(6));
    }

    private static toUsd(amount: number): string {
        return amount > 0 && amount < 0.01 ? '<$0.01' : USD.format(amount);
    }
}
