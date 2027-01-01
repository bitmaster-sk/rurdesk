import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { DurationFormatter } from 'src/app/shared/duration/duration.formatter';
import { AgentClock } from '../../service/agent-clock.service';

@Component({
    selector: 'app-agent-time',
    template: '{{ elapsed() }}',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgentTimeComponent {
    /** Finished stretches of work, without the wait for a person. */
    public readonly elapsedMs = input.required<number | null>();
    /** Start of the stretch that runs now. */
    public readonly runningSince = input.required<string | null>();

    private readonly clock = inject(AgentClock);
    private readonly isRunning = computed(() => !!this.runningSince());

    protected readonly elapsed = computed(() => {
        const elapsedMs = this.elapsedMs();
        const runningSince = this.runningSince();
        if (elapsedMs === null && !runningSince) {
            return '';
        }
        const running = runningSince
            ? Math.max(0, this.clock.now() - new Date(runningSince).getTime())
            : 0;
        return DurationFormatter.elapsedToString(((elapsedMs ?? 0) + running) / 1000);
    });

    public constructor() {
        effect(onCleanup => {
            if (this.isRunning()) {
                onCleanup(this.clock.watch());
            }
        });
    }
}
