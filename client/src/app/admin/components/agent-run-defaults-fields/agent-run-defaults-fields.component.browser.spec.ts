import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { describe, expect, it } from 'vitest';
import { TablerIconStub } from 'src/testing/stubs';
import { UiModule } from 'src/app/ui/ui.module';
import { AgentRunDefaultsFieldsComponent } from './agent-run-defaults-fields.component';
import { AgentEffortHintComponent } from 'src/app/agent/components/agent-effort-hint/agent-effort-hint.component';
import { AgentEffortLabelComponent } from 'src/app/agent/components/agent-effort-label/agent-effort-label.component';
import { AgentEffortMeterComponent } from 'src/app/agent/components/agent-effort-meter/agent-effort-meter.component';
import { AGENT_EFFORTS } from 'src/app/agent/constants/agent-effort.constants';
import { AgentEffort } from 'src/app/agent/model/agent-effort.enum';
import { AgentStage } from 'src/app/agent/model/agent-stage.enum';
import { AgentStageOptionsByStage } from 'src/app/agent/model/agent-stage-options.model';
import { Fixtures } from 'src/testing/fixtures';
import { AgentRunDefaultsMode } from '../../constants/agent-run-defaults-mode.enum';
import { AgentStageDefaultsFormBuilder } from '../../util/agent-stage-defaults-form';

@Component({
    standalone: false,
    template: `
        <form [formGroup]="form">
            <app-agent-run-defaults-fields
                idPrefix="t"
                [mode]="mode()"
                [inherited]="inherited()"
                [stored]="stored()"
                [effortLevels]="effortLevels()"
                [modelControl]="form.controls.model"
                [models]="models()"
                [chosenModel]="chosenModel()"
                [usedModel]="usedModel()"
                [modelDefault]="modelDefault()"
            />
        </form>
    `
})
class HostComponent {
    public readonly form = new FormGroup({
        model: new FormControl<string | null>(null),
        stageDefaults: AgentStageDefaultsFormBuilder.buildForAgent()
    });
    public readonly mode = signal(AgentRunDefaultsMode.Create);
    public readonly effortLevels = signal<readonly AgentEffort[]>(AGENT_EFFORTS);
    public readonly stored = signal<AgentStageOptionsByStage>({});
    public readonly models = signal<string[]>(['openai/glm-5.3', 'openai/kimi']);
    public readonly chosenModel = signal<string | null>(null);
    public readonly usedModel = signal<string | null>('openai/glm-5.3');
    public readonly modelDefault = signal<string | null>(null);
    public readonly inherited = signal<AgentStageOptionsByStage | null>(null);
}

describe('AgentRunDefaultsFieldsComponent (browser)', () => {
    async function render(
        inherited: AgentStageOptionsByStage | null,
        options: {
            mode?: AgentRunDefaultsMode;
            effortLevels?: AgentEffort[];
            usedModel?: string | null;
            chosenModel?: string;
            modelDefault?: string;
            models?: string[];
            values?: AgentStageOptionsByStage;
        } = {}
    ) {
        await TestBed.configureTestingModule({
            imports: [ReactiveFormsModule, TranslateModule.forRoot(), TablerIconStub, UiModule],
            declarations: [
                HostComponent,
                AgentRunDefaultsFieldsComponent,
                AgentEffortHintComponent,
                AgentEffortLabelComponent,
                AgentEffortMeterComponent
            ]
        }).compileComponents();
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.inherited.set(inherited);
        fixture.componentInstance.mode.set(options.mode ?? AgentRunDefaultsMode.Settings);
        fixture.componentInstance.effortLevels.set(options.effortLevels ?? AGENT_EFFORTS);
        if (options.usedModel !== undefined) {
            fixture.componentInstance.usedModel.set(options.usedModel);
        }
        if (options.models) {
            fixture.componentInstance.models.set(options.models);
        }
        fixture.componentInstance.form.controls.model.setValue(options.chosenModel ?? null);
        fixture.componentInstance.chosenModel.set(options.chosenModel ?? null);
        fixture.componentInstance.modelDefault.set(options.modelDefault ?? null);
        const values = options.values ?? {
            [AgentStage.Brainstorming]: { maxTurns: 120, effort: AgentEffort.High }
        };
        fixture.componentInstance.stored.set(values);
        AgentStageDefaultsFormBuilder.patch(
            fixture.componentInstance.form.controls.stageDefaults,
            values
        );
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return { fixture, root: fixture.nativeElement as HTMLElement };
    }

    function turns(root: HTMLElement, stage: AgentStage): HTMLInputElement {
        return root.querySelector(`[data-testid="t-${stage}-max-turns"]`) as HTMLInputElement;
    }

    function effort(root: HTMLElement, stage: AgentStage): string {
        return root.querySelector(`[data-testid="t-${stage}-effort"]`)?.textContent ?? '';
    }

    function text(root: HTMLElement, testId: string): string {
        return root.querySelector(`[data-testid="t-${testId}"]`)?.textContent ?? '';
    }

    function help(root: HTMLElement, field: string): string | null | undefined {
        return root.querySelector(`[data-testid="t-${field}-help"]`)?.getAttribute('aria-label');
    }

    it('offers a row for every stage an agent runs, grouped by run kind', async () => {
        const { root } = await render(null);

        expect(root.querySelector('legend')?.textContent).toContain('AGENT_API_KEY.STAGE_DEFAULTS');
        expect(root.textContent).toContain('AGENT.RUN_KIND.ISSUE');
        expect(root.textContent).toContain('AGENT.RUN_KIND.RELEASE_NOTES');
        expect(
            [
                AgentStage.Brainstorming,
                AgentStage.Design,
                AgentStage.ImplementationPlan,
                AgentStage.Implementation,
                AgentStage.ReleaseNotes
            ].every(stage => turns(root, stage))
        ).toBe(true);
        expect(turns(root, AgentStage.Pickup)).toBeNull();
    });

    it('shows the values of the parent form', async () => {
        const { root } = await render(null, { mode: AgentRunDefaultsMode.Edit });

        expect(turns(root, AgentStage.Brainstorming).value).toBe('120');
        expect(effort(root, AgentStage.Brainstorming)).toContain('AGENT_EFFORT.LEVEL.HIGH');
        expect(turns(root, AgentStage.Design).value).toBe('');
        expect(effort(root, AgentStage.Design)).toContain('SETTINGS.AGENT_EFFORT_MODEL_DEFAULT');
    });

    it('writes a typed limit into the stage of the parent form', async () => {
        const { fixture, root } = await render(null);
        const input = turns(root, AgentStage.ReleaseNotes);

        input.value = '60';
        input.dispatchEvent(new Event('input'));

        expect(
            fixture.componentInstance.form.controls.stageDefaults.controls[AgentStage.ReleaseNotes]
                .controls.maxTurns.value
        ).toBe(60);
    });

    it('shows the turn limit an empty stage takes from the app settings', async () => {
        const { root } = await render(
            Fixtures.appAgentStageDefaults({ [AgentStage.Design]: { maxTurns: 150 } }),
            { mode: AgentRunDefaultsMode.Edit }
        );

        expect(turns(root, AgentStage.Design).placeholder).toBe('AGENT_API_KEY.FROM_SETTINGS');
        expect(effort(root, AgentStage.Design)).toContain('SETTINGS.AGENT_EFFORT_MODEL_DEFAULT');
        expect(help(root, 'design-effort')).toBe('AGENT_EFFORT.DEFAULT_FROM_MODEL');
    });

    it('leaves the turn limit without a placeholder where nothing is inherited', async () => {
        const { root } = await render(null);

        expect(turns(root, AgentStage.Design).placeholder).toBe('');
        expect(root.textContent).not.toContain('AGENT_API_KEY.STAGE_DEFAULTS_HINT');
    });

    function select(root: HTMLElement, stage: AgentStage): HTMLElement {
        return root.querySelector(`[data-testid="t-${stage}-effort"] .ui-select-trigger`)!;
    }

    function offered(fixture: ComponentFixture<HostComponent>, stage: AgentStage): string[] {
        select(fixture.nativeElement as HTMLElement, stage).click();
        fixture.detectChanges();
        return [...document.querySelectorAll('.ui-select-panel__option')].map(
            option => option.textContent?.replace(/\s+/g, ' ').trim() ?? ''
        );
    }

    function isDisabled(root: HTMLElement, stage: AgentStage): boolean {
        return (
            select(root, stage).getAttribute('aria-disabled') === 'true' ||
            select(root, stage).hasAttribute('disabled')
        );
    }

    describe('of the app settings', () => {
        it('offers turn limits only', async () => {
            const { root } = await render(null);

            expect(turns(root, AgentStage.Design)).not.toBeNull();
            expect(root.querySelector('ui-select')).toBeNull();
            expect(root.textContent).not.toContain('AGENT.RUN_KIND.CHAT');
            expect(root.textContent).not.toContain('AGENT_API_KEY.EFFORT_AFTER_REPORT');
        });
    });

    describe('of a new agent', () => {
        it('offers turn limits only and says when the effort can be set', async () => {
            const { root } = await render(null, { mode: AgentRunDefaultsMode.Create });

            expect(turns(root, AgentStage.Design)).not.toBeNull();
            expect(root.querySelector('ui-select')).toBeNull();
            expect(root.textContent).toContain('AGENT_API_KEY.EFFORT_AFTER_REPORT');
        });
    });

    describe('of an existing agent', () => {
        const EDIT = { mode: AgentRunDefaultsMode.Edit, values: {} };

        function overrides(root: HTMLElement): HTMLDetailsElement {
            return root.querySelector('[data-testid="t-overrides"]')!;
        }

        it('offers only the levels of the model the agent runs on', async () => {
            const { fixture } = await render(null, {
                ...EDIT,
                effortLevels: [AgentEffort.Low, AgentEffort.High]
            });

            expect(offered(fixture, AgentStage.Default)).toEqual([
                'AGENT_EFFORT.LEVEL.LOW',
                'AGENT_EFFORT.LEVEL.HIGH'
            ]);
        });

        it('keeps the overrides closed until one is set', async () => {
            const { root } = await render(null, EDIT);
            expect(overrides(root).open).toBe(false);
        });

        it('opens the overrides when one is stored', async () => {
            const { root } = await render(null, {
                ...EDIT,
                values: { [AgentStage.Chat]: { effort: AgentEffort.Low } }
            });
            expect(overrides(root).open).toBe(true);
        });

        it('sets an effort without a turn limit for the agent chat', async () => {
            const { root } = await render(null, EDIT);

            expect(root.textContent).toContain('AGENT.RUN_KIND.CHAT');
            expect(select(root, AgentStage.Chat)).not.toBeNull();
            expect(turns(root, AgentStage.Chat)).toBeNull();
        });

        it('an empty override shows the default of the agent', async () => {
            const { root } = await render(null, {
                ...EDIT,
                values: { [AgentStage.Default]: { effort: AgentEffort.High } }
            });

            expect(effort(root, AgentStage.Design)).toContain('AGENT_EFFORT.LEVEL.HIGH');
            expect(help(root, 'design-effort')).toBe('AGENT_API_KEY.FROM_DEFAULT_ABOVE');
        });

        it('names the model the agent runs on when none is chosen and its source', async () => {
            const { root } = await render(null, {
                ...EDIT,
                modelDefault: 'openai/kimi'
            });

            expect(text(root, 'model')).toContain('openai/kimi');
            expect(help(root, 'model')).toBe('AGENT_API_KEY.MODEL_FROM_GATEWAY');
        });

        it('keeps a chosen model the gateway no longer offers and says what runs', async () => {
            const { root } = await render(null, { ...EDIT, chosenModel: 'openai/gone' });

            expect(text(root, 'model')).toContain('openai/gone');
            expect(text(root, 'model-unavailable')).toContain('AGENT_API_KEY.MODEL_UNAVAILABLE');
        });

        it('writes the picked model into the form', async () => {
            const { fixture, root } = await render(null, EDIT);

            root.querySelector<HTMLElement>('[data-testid="t-model"] .ui-select-trigger')!.click();
            fixture.detectChanges();
            document.querySelectorAll<HTMLElement>('.ui-select-panel__option')[1].click();

            expect(fixture.componentInstance.form.controls.model.value).toBe('openai/kimi');
        });

        it('asks for a restart when the gateway reported no models', async () => {
            const { root } = await render(null, { ...EDIT, models: [], usedModel: null });

            expect(root.querySelector('[data-testid="t-model"]')).toBeNull();
            expect(root.textContent).toContain('AGENT_API_KEY.MODELS_NOT_REPORTED');
        });

        it('marks a stored level the default model does not have and keeps it', async () => {
            const { fixture, root } = await render(null, {
                ...EDIT,
                effortLevels: [AgentEffort.High],
                values: { [AgentStage.Default]: { effort: AgentEffort.Medium } }
            });

            expect(effort(root, AgentStage.Default)).toContain('AGENT_EFFORT.LEVEL.MEDIUM');
            expect(
                root.querySelector('[data-testid="t-default-unavailable"]')?.textContent
            ).toContain('AGENT_EFFORT.UNAVAILABLE_CHOICE');
            expect(offered(fixture, AgentStage.Default)).toEqual([
                expect.stringContaining('AGENT_EFFORT.NOT_AVAILABLE'),
                'AGENT_EFFORT.LEVEL.HIGH'
            ]);
            expect(
                fixture.componentInstance.form.controls.stageDefaults.controls[AgentStage.Default]
                    .controls.effort.value
            ).toBe(AgentEffort.Medium);
        });

        it('locks the effort until the gateway reports a default model', async () => {
            const { root } = await render(null, {
                ...EDIT,
                usedModel: null,
                values: { [AgentStage.Default]: { effort: AgentEffort.High } }
            });

            expect(isDisabled(root, AgentStage.Default)).toBe(true);
            expect(effort(root, AgentStage.Default)).toContain('AGENT_EFFORT.LEVEL.HIGH');
            expect(root.textContent).toContain('AGENT_API_KEY.EFFORT_AFTER_REPORT');
        });

        it('offers nothing but clearing a stored level when the model has no levels', async () => {
            const { root } = await render(null, {
                ...EDIT,
                effortLevels: [],
                values: { [AgentStage.Default]: { effort: AgentEffort.High } }
            });

            expect(isDisabled(root, AgentStage.Default)).toBe(false);
            expect(isDisabled(root, AgentStage.Chat)).toBe(true);
            expect(root.textContent).toContain('AGENT_API_KEY.EFFORT_NO_LEVELS');
        });
    });
});
