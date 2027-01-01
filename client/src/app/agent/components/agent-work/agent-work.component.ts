import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { AgentState } from '../../constants/agent-state.enum';
import { AgentWorkView } from '../../entity/agent-work.entity';
import { STAGE_LABELS } from '../../model/agent-stage.enum';

@Component({
    selector: 'app-agent-work',
    templateUrl: './agent-work.component.html',
    styleUrls: ['./agent-work.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgentWorkComponent {
    public readonly work = input.required<AgentWorkView | null>();

    protected readonly AgentState = AgentState;

    protected readonly stageLabel = computed(() => {
        const stage = this.work()?.stage ?? '';
        return (STAGE_LABELS as Record<string, string>)[stage] ?? stage;
    });
}
