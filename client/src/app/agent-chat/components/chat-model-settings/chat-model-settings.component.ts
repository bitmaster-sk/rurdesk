import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    input,
    linkedSignal,
    output
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { AGENT_EFFORT_LABELS } from 'src/app/agent/constants/agent-effort.constants';
import { AgentEffortConverter } from 'src/app/agent/converter/agent-effort.converter';
import { AgentEffort } from 'src/app/agent/model/agent-effort.enum';
import { AgentEffortHintService } from 'src/app/agent/service/agent-effort-hint.service';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { AgentConversationSettings, AgentChatChoices } from '../../model/agent-conversation.model';

interface ModelOption {
    value: string | null;
    label: string;
}

interface EffortOption {
    value: AgentEffort | null;
    label: string;
}

/**
 * The model and the effort a conversation's agent answers with; null is the default.
 * Every new `settings` value resets the pickers, also after a refused change.
 */
@Component({
    selector: 'app-chat-model-settings',
    templateUrl: './chat-model-settings.component.html',
    styleUrls: ['./chat-model-settings.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class ChatModelSettingsComponent {
    public readonly choices = input.required<AgentChatChoices>();
    public readonly agentName = input.required<string>();
    public readonly settings = input.required<AgentConversationSettings>();
    public readonly isDisabled = input(false);
    /** Translation key explaining why the settings are disabled. */
    public readonly disabledHint = input<string | null>(null);
    /** Compact: small selects with their labels for screen readers only. */
    public readonly isCompact = input(false);

    public readonly settingsChange = output<AgentConversationSettings>();

    private readonly i18n = inject(I18nService);
    private readonly effortHints = inject(AgentEffortHintService);

    protected readonly modelControl = new FormControl<string | null>(null);
    protected readonly effortControl = new FormControl<AgentEffort | null>(null);

    protected readonly shown = linkedSignal(() => this.settings());

    protected readonly hint = computed(() => (this.isDisabled() ? this.disabledHint() : null));

    protected readonly size = computed(() => (this.isCompact() ? 'small' : undefined));

    protected readonly modelOptions = computed<ModelOption[]>(() => {
        const { models, modelDefault } = this.choices();
        const defaultLabel = this.i18n.instant('AGENT_CHAT.MODEL_DEFAULT', {
            model: modelDefault ?? this.i18n.instant('AGENT_CHAT.MODEL_GATEWAY')
        });
        return [
            { value: null, label: defaultLabel },
            ...models.map(model => ({ value: model, label: model }))
        ];
    });

    private readonly usedModel = computed(() => this.toUsedModel(this.shown().model));

    protected readonly isThinkingSupported = computed(() =>
        AgentEffortConverter.isThinkingSupported(this.usedModel(), this.choices())
    );

    protected readonly effortLevels = computed(() =>
        AgentEffortConverter.levels(this.usedModel(), this.choices())
    );

    protected readonly effortInherited = computed(() =>
        AgentEffortConverter.toAgentInherited(this.choices().effortDefault, this.agentName())
    );

    protected readonly effortHint = computed(() => {
        const { effort } = this.shown();
        if (this.isDisabled()) {
            return '';
        }
        if (effort === null) {
            return this.effortHints.describe(this.effortInherited(), this.effortLevels());
        }
        return this.effortLevels().includes(effort)
            ? ''
            : this.i18n.instant('AGENT_EFFORT.UNAVAILABLE_CHOICE', {
                  effort: this.effortLabel(effort)
              });
    });

    protected readonly effortOptions = computed<EffortOption[]>(() => {
        const { effort } = this.shown();
        const levels = this.effortLevels();
        const inherited = AgentEffortConverter.toOffered(this.effortInherited().effort, levels);
        const options: EffortOption[] = [
            {
                value: null,
                label: this.i18n.instant('AGENT_CHAT.EFFORT_DEFAULT', {
                    effort: inherited
                        ? this.effortLabel(inherited)
                        : this.i18n.instant('AGENT_CHAT.EFFORT_MODEL')
                })
            },
            ...levels.map(level => ({ value: level, label: this.effortLabel(level) }))
        ];
        if (effort !== null && !levels.includes(effort)) {
            options.push({
                value: effort,
                label: this.i18n.instant('AGENT_CHAT.EFFORT_UNAVAILABLE', {
                    effort: this.effortLabel(effort)
                })
            });
        }
        return options;
    });

    public constructor() {
        // Syncing the shown value or the disabled state is not a pick by the user.
        effect(() => {
            this.modelControl.setValue(this.shown().model, { emitEvent: false });
            this.effortControl.setValue(this.shown().effort, { emitEvent: false });
            if (this.isDisabled()) {
                this.modelControl.disable({ emitEvent: false });
                this.effortControl.disable({ emitEvent: false });
            } else {
                this.modelControl.enable({ emitEvent: false });
                this.effortControl.enable({ emitEvent: false });
            }
        });
        const destroyRef = inject(DestroyRef);
        this.modelControl.valueChanges
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(model => this.onPickModel(model));
        this.effortControl.valueChanges
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(effort => this.onPickEffort(effort));
    }

    protected onPickModel(model: string | null): void {
        const levels = AgentEffortConverter.levels(this.toUsedModel(model), this.choices());
        this.change({ model, effort: AgentEffortConverter.toOffered(this.shown().effort, levels) });
    }

    protected onPickEffort(effort: AgentEffort | null): void {
        this.change({ model: this.shown().model, effort });
    }

    private change(settings: AgentConversationSettings): void {
        this.shown.set(settings);
        this.settingsChange.emit(settings);
    }

    // A stored model the gateway dropped is answered by its default, as the server does.
    private toUsedModel(model: string | null): string | null {
        const { models, modelDefault } = this.choices();
        return model !== null && models.includes(model) ? model : modelDefault;
    }

    private effortLabel(effort: AgentEffort): string {
        return this.i18n.instant(AGENT_EFFORT_LABELS[effort]);
    }
}
