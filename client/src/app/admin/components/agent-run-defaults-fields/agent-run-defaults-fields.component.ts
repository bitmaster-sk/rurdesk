import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    OnInit,
    computed,
    effect,
    inject,
    input,
    linkedSignal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, ControlContainer, FormControl, FormGroupDirective } from '@angular/forms';
import { AGENT_EFFORT_LABELS, AGENT_EFFORTS } from 'src/app/agent/constants/agent-effort.constants';
import {
    AGENT_CHAT_DEFAULTS_GROUP,
    AGENT_EFFORT_ONLY_STAGES,
    AGENT_STAGE_DEFAULTS_GROUPS
} from 'src/app/agent/constants/agent-stage-defaults.constants';
import { AgentEffort } from 'src/app/agent/model/agent-effort.enum';
import { AgentStage, STAGE_LABELS } from 'src/app/agent/model/agent-stage.enum';
import { AgentStageOptionsByStage } from 'src/app/agent/model/agent-stage-options.model';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { AgentRunDefaultsMode } from '../../constants/agent-run-defaults-mode.enum';

@Component({
    selector: 'app-agent-run-defaults-fields',
    templateUrl: './agent-run-defaults-fields.component.html',
    styleUrls: ['./agent-run-defaults-fields.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush,
    viewProviders: [{ provide: ControlContainer, useExisting: FormGroupDirective }]
})
export class AgentRunDefaultsFieldsComponent implements OnInit {
    public readonly idPrefix = input.required<string>();
    public readonly mode = input.required<AgentRunDefaultsMode>();
    public readonly groupName = input('stageDefaults');
    public readonly inherited = input<AgentStageOptionsByStage | null>(null);
    public readonly stored = input<AgentStageOptionsByStage>({});
    public readonly effortLevels = input<readonly AgentEffort[]>(AGENT_EFFORTS);
    public readonly modelControl = input<FormControl<string | null> | null>(null);
    public readonly models = input<readonly string[]>([]);
    public readonly chosenModel = input<string | null>(null);
    /** The model the agent runs on: the chosen one or the one of its gateway. */
    public readonly usedModel = input<string | null>(null);
    /** The model the gateway reported as its default. */
    public readonly modelDefault = input<string | null>(null);

    private readonly i18n = inject(I18nService);
    private readonly formDirective = inject(FormGroupDirective);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly effortLabels = AGENT_EFFORT_LABELS;
    protected readonly defaultStage = AgentStage.Default;

    private readonly effortDefault = linkedSignal(
        () => this.stored()[AgentStage.Default]?.effort ?? null
    );

    protected readonly isEdit = computed(() => this.mode() === AgentRunDefaultsMode.Edit);
    protected readonly groups = computed(() =>
        this.isEdit()
            ? [...AGENT_STAGE_DEFAULTS_GROUPS, AGENT_CHAT_DEFAULTS_GROUP]
            : AGENT_STAGE_DEFAULTS_GROUPS
    );
    private readonly hasOverrides = computed(() => {
        const stored = this.stored();
        return this.groups()
            .flatMap(group => group.stages)
            .some(stage => !!(stored[stage]?.maxTurns || stored[stage]?.effort));
    });
    // Clearing the last override must not fold the section under the user's hands.
    protected readonly isOverridesOpen = linkedSignal<boolean, boolean>({
        source: this.hasOverrides,
        computation: (hasOverrides, previous) => hasOverrides || (previous?.value ?? false)
    });
    protected readonly unavailableModel = computed(() => {
        const model = this.chosenModel();
        return model !== null && !this.models().includes(model) ? model : null;
    });
    protected readonly modelOptions = computed(() => {
        const unavailable = this.unavailableModel();
        return unavailable === null ? this.models() : [unavailable, ...this.models()];
    });
    protected readonly effortNote = computed(() => {
        switch (this.mode()) {
            case AgentRunDefaultsMode.Settings:
                return null;
            case AgentRunDefaultsMode.Create:
                return 'AGENT_API_KEY.EFFORT_AFTER_REPORT';
            default:
                if (this.usedModel() === null) {
                    return 'AGENT_API_KEY.EFFORT_AFTER_REPORT';
                }
                return this.effortLevels().length > 0 ? null : 'AGENT_API_KEY.EFFORT_NO_LEVELS';
        }
    });
    protected readonly hasInheritHint = computed(
        () => this.mode() === AgentRunDefaultsMode.Create && !!this.inherited()
    );

    public constructor() {
        effect(() => {
            const stages = [AgentStage.Default, ...this.groups().flatMap(group => group.stages)];
            stages.forEach(stage => {
                const control = this.effortControl(stage);
                if (this.isLocked(stage)) {
                    control?.disable({ emitEvent: false });
                } else {
                    control?.enable({ emitEvent: false });
                }
            });
        });
    }

    public ngOnInit(): void {
        this.effortControl(AgentStage.Default)
            ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(effort => this.effortDefault.set(effort));
    }

    protected stageLabel(stage: AgentStage): string {
        return STAGE_LABELS[stage];
    }

    protected hasTurnLimit(stage: AgentStage): boolean {
        return !AGENT_EFFORT_ONLY_STAGES.includes(stage);
    }

    protected isAvailable(effort: AgentEffort): boolean {
        return this.effortLevels().includes(effort);
    }

    protected unavailableEffort(stage: AgentStage): AgentEffort | null {
        const effort = this.effortControl(stage)?.value;
        return effort && !this.isAvailable(effort) ? effort : null;
    }

    /** The levels of the model plus the stored one, so that a level it no longer has stays visible. */
    protected efforts(stage: AgentStage): AgentEffort[] {
        const stored = this.stored()[stage]?.effort;
        return AGENT_EFFORTS.filter(effort => this.isAvailable(effort) || effort === stored);
    }

    protected isLocked(stage: AgentStage): boolean {
        return this.usedModel() === null || this.efforts(stage).length === 0;
    }

    protected turnsPlaceholder(stage: AgentStage): string {
        const maxTurns = this.inherited()?.[stage]?.maxTurns;
        return maxTurns
            ? this.i18n.instant('AGENT_API_KEY.FROM_SETTINGS', { value: maxTurns })
            : '';
    }

    protected isEffortInherited(stage: AgentStage): boolean {
        return this.isEdit() && !this.effortControl(stage)?.value;
    }

    protected effortPlaceholder(stage: AgentStage): string {
        const effort = this.isDefaultAboveUsed(stage) ? this.effortDefault() : null;
        return this.i18n.instant(
            effort && this.isAvailable(effort)
                ? AGENT_EFFORT_LABELS[effort]
                : 'SETTINGS.AGENT_EFFORT_MODEL_DEFAULT'
        );
    }

    protected effortSource(stage: AgentStage): string {
        return this.i18n.instant(
            this.isDefaultAboveUsed(stage)
                ? 'AGENT_API_KEY.FROM_DEFAULT_ABOVE'
                : 'AGENT_EFFORT.DEFAULT_FROM_MODEL'
        );
    }

    private isDefaultAboveUsed(stage: AgentStage): boolean {
        return stage !== AgentStage.Default && this.effortDefault() !== null;
    }

    private effortControl(stage: AgentStage): AbstractControl<AgentEffort | null> | null {
        return this.formDirective.form.get([this.groupName(), stage, 'effort']);
    }
}
