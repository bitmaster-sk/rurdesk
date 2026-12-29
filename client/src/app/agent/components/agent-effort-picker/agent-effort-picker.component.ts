import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { AGENT_EFFORTS, AGENT_EFFORT_LABELS } from '../../constants/agent-effort.constants';
import { AgentEffortInherited } from '../../entity/agent-effort.entity';
import { AgentEffort } from '../../model/agent-effort.enum';
import { AgentEffortHintService } from '../../service/agent-effort-hint.service';

@Component({
    selector: 'app-agent-effort-picker',
    templateUrl: './agent-effort-picker.component.html',
    styleUrls: ['./agent-effort-picker.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgentEffortPickerComponent {
    private static nextId = 0;

    public readonly effort = input<AgentEffort | null>(null);
    public readonly levels = input<readonly AgentEffort[]>(AGENT_EFFORTS);
    public readonly inherited = input<AgentEffortInherited | null>(null);
    public readonly label = input('AGENT_EFFORT.LABEL');
    public readonly size = input<'small' | 'medium'>('small');
    public readonly testId = input('effort');
    /** Explains the default instead of the text made from `inherited`. */
    public readonly hint = input<string | null>(null);
    public readonly isDisabled = input(false);

    public readonly effortPicked = output<AgentEffort | null>();

    private readonly hints = inject(AgentEffortHintService);

    protected readonly labels = AGENT_EFFORT_LABELS;
    protected readonly labelId = `agent-effort-picker-${AgentEffortPickerComponent.nextId++}`;
    protected readonly labelClass = computed(() =>
        this.size() === 'small' ? 'ui-color-text-muted text-xs' : 'ui-color-text-muted text-sm'
    );
    protected readonly help = computed(() => {
        const inherited = this.inherited();
        return this.hint() ?? (inherited ? this.hints.describe(inherited, this.levels()) : null);
    });

    protected readonly unavailableEffort = computed(() => {
        const effort = this.effort();
        return effort !== null && !this.levels().includes(effort) ? effort : null;
    });

    protected onPick(level: AgentEffort | null): void {
        const effort = level === this.effort() ? null : level;
        if (effort !== this.effort()) {
            this.effortPicked.emit(effort);
        }
    }
}
