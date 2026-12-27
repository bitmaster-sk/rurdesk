import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { UiMeterLevel } from '../../../ui/components/meter/meter-level';
import { AgentBudgetConverter } from '../../converter/agent-budget.converter';

@Component({
    selector: 'app-agent-budget',
    templateUrl: './agent-budget.component.html',
    styleUrls: ['./agent-budget.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgentBudgetComponent {
    /** US dollars; null when the cost is unknown. */
    public readonly spent = input.required<number | null>();
    /** US dollars; null means no cap. */
    public readonly cap = input<number | null>(null);
    /** Shows the spending also below 80 % of the cap. */
    public readonly isAlways = input(false);
    public readonly isEstimated = input(false);

    protected readonly UiMeterLevel = UiMeterLevel;
    protected readonly view = computed(() =>
        AgentBudgetConverter.toView({
            spent: this.spent(),
            cap: this.cap(),
            isAlways: this.isAlways(),
            isEstimated: this.isEstimated()
        })
    );
}
