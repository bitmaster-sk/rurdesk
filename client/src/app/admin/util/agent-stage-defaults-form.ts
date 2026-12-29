import { FormControl, FormGroup, FormRecord, ValidatorFn, Validators } from '@angular/forms';
import {
    AGENT_DEFAULT_STAGES,
    AGENT_EFFORT_ONLY_STAGES
} from 'src/app/agent/constants/agent-stage-defaults.constants';
import { AgentEffort } from 'src/app/agent/model/agent-effort.enum';
import { AgentStage } from 'src/app/agent/model/agent-stage.enum';
import { AgentStageOptionsByStage } from 'src/app/agent/model/agent-stage-options.model';
import { AppStageDefaults } from 'src/app/core/settings/model/app-settings.model';
import { MAX_TURNS_VALIDATORS } from '../constants/max-agent-turns';
import {
    AgentStageDefaultForm,
    AgentStageDefaultsForm
} from '../entity/agent-stage-defaults-form.entity';

export abstract class AgentStageDefaultsFormBuilder {
    public static buildForSettings(): AgentStageDefaultsForm {
        return AgentStageDefaultsFormBuilder.build(AGENT_DEFAULT_STAGES, [
            Validators.required,
            ...MAX_TURNS_VALIDATORS
        ]);
    }

    public static buildForAgent(): AgentStageDefaultsForm {
        return AgentStageDefaultsFormBuilder.build(
            [...AGENT_DEFAULT_STAGES, ...AGENT_EFFORT_ONLY_STAGES],
            MAX_TURNS_VALIDATORS
        );
    }

    public static toOptions(form: AgentStageDefaultsForm): AgentStageOptionsByStage {
        const defaults: AgentStageOptionsByStage = {};
        AgentStageDefaultsFormBuilder.stages(form).forEach(stage => {
            const value = form.controls[stage].getRawValue();
            const maxTurns = value.maxTurns || null;
            const effort = value.effort || null;
            if (maxTurns !== null || effort !== null) {
                defaults[stage] = { maxTurns, effort };
            }
        });
        return defaults;
    }

    public static toSettings(form: AgentStageDefaultsForm): AppStageDefaults {
        const defaults: AppStageDefaults = {};
        AgentStageDefaultsFormBuilder.stages(form).forEach(stage => {
            const { maxTurns } = form.controls[stage].getRawValue();
            if (maxTurns !== null) {
                defaults[stage] = { maxTurns };
            }
        });
        return defaults;
    }

    public static patch(
        form: AgentStageDefaultsForm,
        defaults: AgentStageOptionsByStage,
        options: { emitEvent?: boolean } = {}
    ): void {
        AgentStageDefaultsFormBuilder.stages(form).forEach(stage =>
            form.controls[stage].setValue(
                {
                    maxTurns: defaults[stage]?.maxTurns ?? null,
                    effort: defaults[stage]?.effort ?? null
                },
                options
            )
        );
    }

    /** Clears the efforts that are not among the levels. */
    public static dropUnavailableEfforts(
        form: AgentStageDefaultsForm,
        levels: readonly AgentEffort[]
    ): void {
        AgentStageDefaultsFormBuilder.stages(form).forEach(stage => {
            const { effort } = form.controls[stage].controls;
            if (effort.value !== null && !levels.includes(effort.value)) {
                effort.setValue(null);
            }
        });
    }

    public static isEqual(
        left: AgentStageOptionsByStage,
        right: AgentStageOptionsByStage
    ): boolean {
        return [...AGENT_DEFAULT_STAGES, ...AGENT_EFFORT_ONLY_STAGES].every(
            stage =>
                (left[stage]?.maxTurns ?? null) === (right[stage]?.maxTurns ?? null) &&
                (left[stage]?.effort ?? null) === (right[stage]?.effort ?? null)
        );
    }

    private static build(
        stages: AgentStage[],
        turnValidators: ValidatorFn[]
    ): AgentStageDefaultsForm {
        const form = new FormRecord<AgentStageDefaultForm>({});
        stages.forEach(stage =>
            form.addControl(
                stage,
                new FormGroup({
                    maxTurns: new FormControl<number | null>(
                        null,
                        AGENT_EFFORT_ONLY_STAGES.includes(stage) ? [] : turnValidators
                    ),
                    effort: new FormControl<AgentEffort | null>(null, { updateOn: 'change' })
                })
            )
        );
        return form;
    }

    private static stages(form: AgentStageDefaultsForm): AgentStage[] {
        return Object.keys(form.controls) as AgentStage[];
    }
}
