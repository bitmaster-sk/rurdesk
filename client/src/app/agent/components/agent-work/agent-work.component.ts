import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { DurationFormatter } from 'src/app/shared/duration/duration.formatter';
import { AgentState } from '../../constants/agent-state.enum';
import { AgentWorkView } from '../../entity/agent-work.entity';
import { STAGE_LABELS } from '../../model/agent-stage.enum';
import { AgentClock } from '../../service/agent-clock.service';

@Component({
    selector: 'app-agent-work',
    templateUrl: './agent-work.component.html',
    styleUrls: ['./agent-work.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgentWorkComponent {
    public readonly work = input.required<AgentWorkView | null>();

    private readonly clock = inject(AgentClock);
    private readonly isRunning = computed(() => !!this.work()?.runningSince);

    protected readonly AgentState = AgentState;

    protected readonly stageLabel = computed(() => {
        const stage = this.work()?.stage ?? '';
        return (STAGE_LABELS as Record<string, string>)[stage] ?? stage;
    });

    protected readonly elapsed = computed(() => {
        const work = this.work();
        if (!work || (work.elapsedMs === null && !work.runningSince)) {
            return null;
        }
        const running = work.runningSince
            ? Math.max(0, this.clock.now() - new Date(work.runningSince).getTime())
            : 0;
        return DurationFormatter.elapsedToString(((work.elapsedMs ?? 0) + running) / 1000);
    });

    public constructor() {
        effect(onCleanup => {
            if (this.isRunning()) {
                onCleanup(this.clock.watch());
            }
        });
    }
}
