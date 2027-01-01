import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import en from 'src/assets/i18n/en.json';
import { AgentModule } from '../../agent.module';
import { AgentStageProgress, AgentStageStatus } from '../../model/agent-run.model';
import 'src/styles.scss';

type Stage = Pick<AgentStageProgress, 'stage' | 'status'>;

const SKY_600 = 'rgb(2, 132, 199)';
const AMBER_600 = 'rgb(217, 119, 6)';
const GREEN_700 = 'rgb(21, 128, 61)';
const RED_600 = 'rgb(220, 38, 38)';
const SURFACE_200 = 'rgb(237, 232, 227)';
const SURFACE_500 = 'rgb(168, 144, 128)';

@Component({
    standalone: false,
    template: `
        <app-agent-stages-bar [stages]="stages()" />
    `
})
class HostComponent {
    public readonly stages = signal<Stage[]>([]);
}

describe('AgentStagesBarComponent (browser)', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [AgentModule, RouterModule.forRoot([]), TranslateModule.forRoot()]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    function render(stages: Stage[]) {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.stages.set(stages);
        fixture.detectChanges();
        const host = fixture.nativeElement.querySelector('app-agent-stages-bar') as HTMLElement;
        const segments = [...host.querySelectorAll<HTMLElement>('.stages-bar__segment')];
        return { host, bar: host.querySelector('[role="img"]'), segments };
    }

    it('draws one segment per stage in order, coloured by its status', () => {
        const { segments } = render([
            { stage: 'pickup', status: 'done' },
            { stage: 'brainstorming', status: 'failed' },
            { stage: 'design', status: 'awaiting_approval' },
            { stage: 'implementation_plan', status: 'active' },
            { stage: 'implementation', status: 'pending' },
            { stage: 'release_notes', status: 'skipped' }
        ]);
        expect(segments.map(segment => getComputedStyle(segment).backgroundColor)).toEqual([
            GREEN_700,
            RED_600,
            AMBER_600,
            SKY_600,
            SURFACE_500,
            SURFACE_200
        ]);
        for (const segment of segments) {
            expect(segment.offsetWidth).toBe(7);
            expect(segment.offsetHeight).toBe(5);
        }
    });

    it('draws an unknown status as pending', () => {
        const { segments } = render([{ stage: 'pickup', status: 'on_hold' as AgentStageStatus }]);
        expect(getComputedStyle(segments[0]).backgroundColor).toBe(SURFACE_500);
    });

    it('says every stage and its status to a screen reader', () => {
        const { bar } = render([
            { stage: 'pickup', status: 'done' },
            { stage: 'design', status: 'awaiting_approval' }
        ]);
        expect(bar?.getAttribute('aria-label')).toBe(
            'Pickup: Done · Design: Waiting for your review'
        );
    });

    it('lists every stage on its own line on hover', async () => {
        const { bar } = render([
            { stage: 'pickup', status: 'done' },
            { stage: 'design', status: 'awaiting_approval' }
        ]);
        bar?.dispatchEvent(new MouseEvent('mouseenter'));
        const lines = () =>
            [...document.querySelectorAll<HTMLElement>('ui-tooltip .stages-bar__line')].map(line =>
                [...line.children].map(part => part.textContent?.trim()).filter(Boolean)
            );
        await vi.waitFor(() =>
            expect(lines()).toEqual([
                ['Pickup', 'Done'],
                ['Design', 'Waiting for your review']
            ])
        );
        const [first, second] = [
            ...document.querySelectorAll<HTMLElement>('ui-tooltip .stages-bar__name')
        ].map(name => name.getBoundingClientRect());
        expect(second.top).toBeGreaterThanOrEqual(first.bottom);
    });

    it('names an unknown stage by its raw name', () => {
        const { bar } = render([{ stage: 'security_scan', status: 'done' }]);
        expect(bar?.getAttribute('aria-label')).toBe('security_scan: Done');
    });

    it('draws nothing without stages', () => {
        const { host, bar } = render([]);
        expect(bar).toBeNull();
        expect(getComputedStyle(host).display).toBe('none');
    });
});
