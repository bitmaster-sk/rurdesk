import { UiMeterLevel } from '../../ui/components/meter/meter-level';

export interface AgentBudgetSource {
    spent: number | null;
    /** Null means no cap; zero is a valid cap. */
    cap: number | null;
    isAlways: boolean;
    isEstimated: boolean;
}

export interface AgentBudgetView {
    text: string;
    /** Null when there is no cap to compare with. */
    percent: number | null;
    level: UiMeterLevel;
}
