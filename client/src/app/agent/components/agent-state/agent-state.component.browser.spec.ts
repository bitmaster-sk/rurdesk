import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import en from 'src/assets/i18n/en.json';
import { applyReducedMotionStyles } from 'src/testing/media';
import { AgentModule } from '../../agent.module';
import { AgentState } from '../../constants/agent-state.enum';
import 'src/styles.scss';

const SKY_600 = 'rgb(2, 132, 199)';
const SKY_700 = 'rgb(3, 105, 161)';
const AMBER_600 = 'rgb(217, 119, 6)';
const AMBER_700 = 'rgb(180, 83, 9)';
const PURPLE_600 = 'rgb(147, 51, 234)';
const PURPLE_700 = 'rgb(126, 34, 206)';
const RED_600 = 'rgb(220, 38, 38)';
const RED_700 = 'rgb(185, 28, 28)';
const GREEN_700 = 'rgb(21, 128, 61)';
const SURFACE_400 = 'rgb(200, 184, 171)';
const SURFACE_500 = 'rgb(168, 144, 128)';
const SURFACE_600 = 'rgb(117, 102, 92)';
const TRANSPARENT = 'rgba(0, 0, 0, 0)';

@Component({
    standalone: false,
    template: `
        <app-agent-state [state]="state()" [label]="label()" />
    `
})
class HostComponent {
    public readonly state = signal(AgentState.Working);
    public readonly label = signal<string | undefined>(undefined);
}

describe('AgentStateComponent (browser)', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [AgentModule, RouterModule.forRoot([]), TranslateModule.forRoot()]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    function render(state: AgentState, label?: string) {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.state.set(state);
        fixture.componentInstance.label.set(label);
        fixture.detectChanges();
        const badge = fixture.nativeElement.querySelector('app-agent-state') as HTMLElement;
        const dot = badge.querySelector('.agent-state__dot') as HTMLElement;
        return { badge, dot };
    }

    it.each([
        [AgentState.Working, 'Working', SKY_600, SKY_700],
        [AgentState.Waiting, 'Needs you', AMBER_600, AMBER_700],
        [AgentState.Queued, 'Queued', SURFACE_400, SURFACE_600],
        [AgentState.Paused, 'Paused', SURFACE_600, SURFACE_600],
        [AgentState.Blocked, 'Blocked', PURPLE_600, PURPLE_700],
        [AgentState.Failed, 'Failed', RED_600, RED_700],
        [AgentState.Idle, 'Idle', SURFACE_400, SURFACE_600],
        [AgentState.Done, 'Done', GREEN_700, GREEN_700]
    ])('shows %s as "%s" with a coloured dot and text', (state, text, dotColor, textColor) => {
        const { badge, dot } = render(state);
        expect(badge.textContent?.trim()).toBe(text);
        expect(getComputedStyle(dot).backgroundColor).toBe(dotColor);
        expect(getComputedStyle(badge).color).toBe(textColor);
        expect(getComputedStyle(badge).backgroundColor).toBe(TRANSPARENT);
    });

    it('shows offline as a hollow dot', () => {
        const { badge, dot } = render(AgentState.Offline);
        expect(badge.textContent?.trim()).toBe('Offline');
        expect(getComputedStyle(dot).backgroundColor).toBe(TRANSPARENT);
        expect(getComputedStyle(dot).borderTopColor).toBe(SURFACE_500);
        expect(getComputedStyle(dot).borderTopStyle).toBe('solid');
        expect(getComputedStyle(badge).color).toBe(SURFACE_600);
        expect(getComputedStyle(badge).backgroundColor).toBe(TRANSPARENT);
    });

    it('replaces the text with a label and keeps the colour', () => {
        const { badge } = render(AgentState.Working, 'busy');
        expect(badge.textContent?.trim()).toBe('busy');
        expect(getComputedStyle(badge).color).toBe(SKY_700);
    });

    it.each(Object.values(AgentState))('pulses only while working or waiting: %s', state => {
        const isPulsing = getComputedStyle(render(state).dot).animationName !== 'none';
        expect(isPulsing).toBe([AgentState.Working, AgentState.Waiting].includes(state));
    });

    it.each([AgentState.Working, AgentState.Waiting])(
        'does not pulse with reduced motion: %s',
        state => {
            const { dot } = render(state);
            const restore = applyReducedMotionStyles();
            try {
                expect(getComputedStyle(dot).animationName).toBe('none');
            } finally {
                restore();
            }
        }
    );
});
