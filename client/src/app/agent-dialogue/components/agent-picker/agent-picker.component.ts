import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    output,
    signal
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { distinctUntilChanged, switchMap } from 'rxjs';
import { AgentConversationApi } from '../../api/agent-conversation.api.service';
import {
    AgentConversationAgent,
    AgentConversationSettings,
    AgentDialogueChoice
} from '../../model/agent-conversation.model';

const DEFAULTS: AgentConversationSettings = { model: null, effort: null };

/**
 * Picks the agent of a new dialogue, its model and effort. The agents are the members of the
 * project, or without one every agent sharing a project with the user.
 */
@Component({
    selector: 'app-agent-picker',
    templateUrl: './agent-picker.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'flex flex-col gap-[var(--ui-space-xl)]' },
    standalone: false
})
export class AgentPickerComponent {
    public readonly idProject = input<number | null>(null);
    public readonly inputId = input('agent-picker');
    /** Translation key shown when no agent can be picked. */
    public readonly emptyKey = input('AGENT_CHAT.NEW_FORM.NO_AGENTS');

    /** Null while no agent can be picked. */
    public readonly choiceChange = output<AgentDialogueChoice | null>();

    private readonly api = inject(AgentConversationApi);

    protected readonly agentControl = new FormControl<number | null>(null);
    protected readonly agents = signal<AgentConversationAgent[] | null>(null);
    protected readonly settings = signal<AgentConversationSettings>(DEFAULTS);
    private readonly idUserAgent = signal<number | null>(null);
    protected readonly agent = computed(
        () => this.agents()?.find(({ idUser }) => idUser === this.idUserAgent()) ?? null
    );

    public constructor() {
        this.agentControl.valueChanges
            .pipe(distinctUntilChanged(), takeUntilDestroyed())
            .subscribe(idUserAgent => {
                this.idUserAgent.set(idUserAgent);
                this.onSettings(DEFAULTS);
            });
        toObservable(this.idProject)
            .pipe(
                switchMap(idProject => this.api.loadAgents$(idProject)),
                takeUntilDestroyed()
            )
            .subscribe(agents => {
                this.agents.set(agents);
                const idUserAgent = this.agentControl.value;
                if (!agents.some(agent => agent.idUser === idUserAgent)) {
                    this.agentControl.setValue(agents[0]?.idUser ?? null);
                }
            });
    }

    protected onSettings(settings: AgentConversationSettings): void {
        this.settings.set(settings);
        const idUserAgent = this.idUserAgent();
        this.choiceChange.emit(idUserAgent === null ? null : { idUserAgent, ...settings });
    }
}
