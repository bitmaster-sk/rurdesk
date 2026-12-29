import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { TablerIconStub, UiTooltipStub } from 'src/testing/stubs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentEffortOrigin } from '../../entity/agent-effort.entity';
import { AgentEffort } from '../../model/agent-effort.enum';
import { AgentEffortHintComponent } from '../agent-effort-hint/agent-effort-hint.component';
import { AgentEffortLabelComponent } from '../agent-effort-label/agent-effort-label.component';
import { AgentEffortMeterComponent } from '../agent-effort-meter/agent-effort-meter.component';
import { AgentEffortPickerComponent } from './agent-effort-picker.component';

describe('AgentEffortPickerComponent (browser)', () => {
    let fixture: ComponentFixture<AgentEffortPickerComponent>;
    let root: HTMLElement;
    let picked: ReturnType<typeof vi.fn<(effort: AgentEffort | null) => void>>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), TablerIconStub, UiTooltipStub],
            declarations: [
                AgentEffortPickerComponent,
                AgentEffortHintComponent,
                AgentEffortLabelComponent,
                AgentEffortMeterComponent
            ]
        }).compileComponents();
        fixture = TestBed.createComponent(AgentEffortPickerComponent);
        root = fixture.nativeElement as HTMLElement;
        picked = vi.fn<(effort: AgentEffort | null) => void>();
        fixture.componentInstance.effortPicked.subscribe(picked);
    });

    function level(effort: AgentEffort): HTMLButtonElement {
        return root.querySelector(`[data-testid="effort-${effort}"]`) as HTMLButtonElement;
    }

    function byDefault(): HTMLButtonElement {
        return root.querySelector('[data-testid="effort-default"]') as HTMLButtonElement;
    }

    function help(): string | null | undefined {
        return root.querySelector('[data-testid="effort-help"]')?.getAttribute('aria-label');
    }

    it('offers the default and the four levels in order', () => {
        fixture.detectChanges();

        const labels = [...root.querySelectorAll('.effort-picker__level')].map(button =>
            button.textContent?.trim()
        );
        expect(labels).toEqual([
            'AGENT_EFFORT.DEFAULT',
            'AGENT_EFFORT.LEVEL.LOW',
            'AGENT_EFFORT.LEVEL.MEDIUM',
            'AGENT_EFFORT.LEVEL.HIGH',
            'AGENT_EFFORT.LEVEL.MAX'
        ]);
    });

    it('emits the level the user clicked', () => {
        fixture.detectChanges();

        level(AgentEffort.High).click();

        expect(picked).toHaveBeenCalledWith(AgentEffort.High);
    });

    it('clicking the chosen level again goes back to the default', () => {
        fixture.componentRef.setInput('effort', AgentEffort.Max);
        fixture.detectChanges();

        expect(level(AgentEffort.Max).getAttribute('aria-pressed')).toBe('true');
        level(AgentEffort.Max).click();

        expect(picked).toHaveBeenCalledWith(null);
    });

    it('presses the default until a level is chosen and goes back to it', () => {
        fixture.detectChanges();
        expect(byDefault().getAttribute('aria-pressed')).toBe('true');
        byDefault().click();
        expect(picked).not.toHaveBeenCalled();

        fixture.componentRef.setInput('effort', AgentEffort.Low);
        fixture.detectChanges();
        expect(byDefault().getAttribute('aria-pressed')).toBe('false');
        byDefault().click();

        expect(picked).toHaveBeenCalledWith(null);
    });

    it('names where the default comes from behind a help icon', () => {
        fixture.componentRef.setInput('inherited', {
            effort: AgentEffort.High,
            origin: AgentEffortOrigin.Agent,
            agentName: 'Kimi'
        });
        fixture.detectChanges();

        expect(help()).toBe('AGENT_EFFORT.DEFAULT_FROM_AGENT');
        expect(level(AgentEffort.High).getAttribute('aria-pressed')).toBe('false');
    });

    it('shows the hint of the parent instead', () => {
        fixture.detectChanges();
        expect(root.querySelector('[data-testid="effort-help"]')).toBeNull();

        fixture.componentRef.setInput('hint', 'Default: from the model');
        fixture.detectChanges();

        expect(help()).toBe('Default: from the model');
    });

    it('offers only the levels of the model', () => {
        fixture.componentRef.setInput('levels', [AgentEffort.Low, AgentEffort.High]);
        fixture.detectChanges();

        expect(level(AgentEffort.Low)).not.toBeNull();
        expect(level(AgentEffort.Medium)).toBeNull();
        expect(level(AgentEffort.Max)).toBeNull();
    });

    it('names a stored choice the model does not have and keeps the way back', () => {
        fixture.componentRef.setInput('levels', [AgentEffort.High]);
        fixture.componentRef.setInput('effort', AgentEffort.Medium);
        fixture.componentRef.setInput('inherited', {
            effort: AgentEffort.High,
            origin: AgentEffortOrigin.Agent,
            agentName: 'Kimi'
        });
        fixture.detectChanges();

        expect(root.querySelector('[data-testid="effort-unavailable"]')?.textContent).toContain(
            'AGENT_EFFORT.UNAVAILABLE_CHOICE'
        );
        expect(level(AgentEffort.High).getAttribute('aria-pressed')).toBe('false');
        byDefault().click();
        expect(picked).toHaveBeenCalledWith(null);
    });

    it('cannot be changed while it is disabled', () => {
        fixture.componentRef.setInput('effort', AgentEffort.Low);
        fixture.componentRef.setInput('isDisabled', true);
        fixture.detectChanges();

        level(AgentEffort.High).click();
        byDefault().click();

        expect(picked).not.toHaveBeenCalled();
    });
});
