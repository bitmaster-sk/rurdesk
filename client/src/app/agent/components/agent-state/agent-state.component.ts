import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { AGENT_STATE_LABELS, AgentState } from '../../constants/agent-state.enum';

@Component({
    selector: 'app-agent-state',
    templateUrl: './agent-state.component.html',
    styleUrls: ['./agent-state.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class]': "'agent-state--' + state()"
    }
})
export class AgentStateComponent {
    public readonly state = input.required<AgentState>();
    /** Replaces the default text of the state. */
    public readonly label = input<string>();

    protected readonly labels = AGENT_STATE_LABELS;
}
