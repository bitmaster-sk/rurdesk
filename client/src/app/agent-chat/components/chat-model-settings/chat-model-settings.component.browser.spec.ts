import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { AgentEffortHintComponent } from 'src/app/agent/components/agent-effort-hint/agent-effort-hint.component';
import { AgentEffortLabelComponent } from 'src/app/agent/components/agent-effort-label/agent-effort-label.component';
import { AgentEffortMeterComponent } from 'src/app/agent/components/agent-effort-meter/agent-effort-meter.component';
import { AgentEffortPickerComponent } from 'src/app/agent/components/agent-effort-picker/agent-effort-picker.component';
import { AgentEffort, AgentEffortSource } from 'src/app/agent/model/agent-effort.enum';
import { Fixtures } from 'src/testing/fixtures';
import { TablerIconStub, UiSelectStub, UiTooltipStub } from 'src/testing/stubs';
import { beforeEach, describe, expect, it } from 'vitest';
import { AgentConversationSettings, AgentChatChoices } from '../../model/agent-conversation.model';
import { ChatModelSettingsComponent } from './chat-model-settings.component';

const GLM = 'openai/glm-5.3';
const OPUS = 'anthropic/claude-opus-5-5';
const KIMI = 'openai/kimi-k2.7-code';
const GPT_4O = 'openai/gpt-4o';

const CHOICES: AgentChatChoices = {
    models: [OPUS, GLM, KIMI, GPT_4O],
    modelDefault: OPUS,
    ...Fixtures.agentChatEfforts({
        effortsByModel: {
            [OPUS]: [AgentEffort.Low, AgentEffort.Medium, AgentEffort.High, AgentEffort.Max],
            [GLM]: [AgentEffort.Low, AgentEffort.High, AgentEffort.Max],
            [KIMI]: [],
            [GPT_4O]: []
        },
        effortDefault: { effort: AgentEffort.Medium, source: AgentEffortSource.Agent }
    })
};

describe('ChatModelSettingsComponent (browser)', () => {
    let fixture: ComponentFixture<ChatModelSettingsComponent>;
    let root: HTMLElement;
    let changed: AgentConversationSettings[];

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [
                TranslateModule.forRoot(),
                ReactiveFormsModule,
                TablerIconStub,
                UiSelectStub,
                UiTooltipStub
            ],
            declarations: [
                ChatModelSettingsComponent,
                AgentEffortHintComponent,
                AgentEffortLabelComponent,
                AgentEffortMeterComponent,
                AgentEffortPickerComponent
            ]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', {
            AGENT_EFFORT: {
                DEFAULT: 'Default',
                LEVEL: { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', MAX: 'Max' },
                DEFAULT_FROM_AGENT: 'Default: {{effort}} (from agent {{name}})',
                DEFAULT_FROM_MODEL: 'Default: from the model',
                UNAVAILABLE_FROM_AGENT: 'Model decides. Agent {{name}} is set to {{effort}}.',
                UNAVAILABLE_CHOICE: 'Model decides. Set to {{effort}}.'
            },
            AGENT_CHAT: {
                EFFORT_DEFAULT: 'Default effort ({{effort}})',
                EFFORT_MODEL: 'model decides',
                EFFORT_UNAVAILABLE: 'Model decides ({{effort}} not available)'
            }
        });
        translate.use('en');
    });

    async function render(
        settings: Partial<AgentConversationSettings> = {},
        inputs: { isCompact?: boolean; isDisabled?: boolean; choices?: AgentChatChoices } = {}
    ): Promise<void> {
        fixture = TestBed.createComponent(ChatModelSettingsComponent);
        fixture.componentRef.setInput('choices', inputs.choices ?? CHOICES);
        fixture.componentRef.setInput('agentName', 'Kimi');
        fixture.componentRef.setInput('settings', { model: null, effort: null, ...settings });
        fixture.componentRef.setInput('isCompact', inputs.isCompact ?? false);
        fixture.componentRef.setInput('isDisabled', inputs.isDisabled ?? false);
        changed = [];
        fixture.componentInstance.settingsChange.subscribe(value => changed.push(value));
        root = fixture.nativeElement as HTMLElement;
        await settle();
    }

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    function select(testId: string): UiSelectStub {
        return fixture.debugElement
            .query(debug => debug.attributes['data-testid'] === testId)
            .injector.get(UiSelectStub);
    }

    function hint(): string {
        const help = root.querySelector('[data-testid="chat-effort-help"]');
        return help?.getAttribute('aria-label') ?? '';
    }

    function level(effort: AgentEffort): HTMLButtonElement | null {
        return root.querySelector(`[data-testid="chat-effort-${effort}"]`);
    }

    it('shows every effort level whole next to a model select in a narrow form', async () => {
        await render({ model: OPUS });
        root.style.width = '400px';
        await settle();

        const picker = root.querySelector<HTMLElement>('.effort-picker')!;

        expect(level(AgentEffort.Max)).not.toBeNull();
        expect(picker.scrollWidth).toBeLessThanOrEqual(picker.clientWidth);
    });

    it('presses the default and says where it comes from', async () => {
        await render();

        const byDefault = root.querySelector('[data-testid="chat-effort-default"]')!;
        expect(byDefault.getAttribute('aria-pressed')).toBe('true');
        expect(hint()).toBe('Default: Medium (from agent Kimi)');
    });

    it('changes the effort and keeps the model', async () => {
        await render({ model: GLM });

        level(AgentEffort.High)!.click();

        expect(changed).toEqual([{ model: GLM, effort: AgentEffort.High }]);
    });

    it('offers the levels of the model and says so when it lacks the default', async () => {
        await render({ model: GLM });

        expect(level(AgentEffort.Medium)).toBeNull();
        expect(hint()).toBe('Model decides. Agent Kimi is set to Medium.');
    });

    it('goes back to the default when the new model lacks the chosen level', async () => {
        await render({ effort: AgentEffort.Medium });

        select('chat-model-select').pick(GLM);
        await settle();
        select('chat-model-select').pick(null);
        await settle();

        expect(changed).toEqual([
            { model: GLM, effort: null },
            { model: null, effort: null }
        ]);
        expect(hint()).toBe('Default: Medium (from agent Kimi)');
    });

    it('keeps the chosen level when the new model has it', async () => {
        await render({ effort: AgentEffort.High });

        select('chat-model-select').pick(GLM);

        expect(changed).toEqual([{ model: GLM, effort: AgentEffort.High }]);
    });

    it.each([KIMI, GPT_4O])('offers no effort for a model without levels', async model => {
        await render({ model });

        expect(root.querySelector('app-agent-effort-picker')).toBeNull();
    });

    it('says the model decides when a stored level is not offered by a changed default', async () => {
        await render(
            { effort: AgentEffort.Medium },
            { choices: { ...CHOICES, modelDefault: GLM } }
        );

        expect(
            root.querySelector('[data-testid="chat-effort-unavailable"]')?.textContent
        ).toContain('Model decides. Set to Medium.');
    });

    it('uses the default model when the stored one is no longer offered', async () => {
        await render({ model: 'openai/gone' }, { choices: { ...CHOICES, modelDefault: GLM } });

        expect(level(AgentEffort.Medium)).toBeNull();
        expect(level(AgentEffort.High)).not.toBeNull();
    });

    it('cannot be changed while it is disabled', async () => {
        await render({}, { isDisabled: true });

        expect(level(AgentEffort.High)!.disabled).toBe(true);
    });

    describe('compact', () => {
        it('names the default effort in the select', async () => {
            await render({}, { isCompact: true });

            expect(root.querySelector('app-agent-effort-picker')).toBeNull();
            expect(select('chat-effort-select').options()).toEqual([
                { value: null, label: 'Default effort (Medium)' },
                { value: AgentEffort.Low, label: 'Low' },
                { value: AgentEffort.Medium, label: 'Medium' },
                { value: AgentEffort.High, label: 'High' },
                { value: AgentEffort.Max, label: 'Max' }
            ]);
        });

        it('picks an effort', async () => {
            await render({}, { isCompact: true });

            select('chat-effort-select').pick(AgentEffort.Low);

            expect(changed).toEqual([{ model: null, effort: AgentEffort.Low }]);
        });

        it('says the model decides when it lacks the default', async () => {
            await render({ model: GLM }, { isCompact: true });

            expect(select('chat-effort-select').options()?.[0]).toEqual({
                value: null,
                label: 'Default effort (model decides)'
            });
        });

        it('keeps a stored level the model lacks and says the model decides', async () => {
            await render({ model: GLM, effort: AgentEffort.Medium }, { isCompact: true });

            expect(select('chat-effort-select').value).toBe(AgentEffort.Medium);
            expect(select('chat-effort-select').options()).toContainEqual({
                value: AgentEffort.Medium,
                label: 'Model decides (Medium not available)'
            });
        });

        it('is locked together with the model', async () => {
            await render({}, { isCompact: true, isDisabled: true });

            expect(select('chat-effort-select').isDisabled).toBe(true);
        });
    });
});
