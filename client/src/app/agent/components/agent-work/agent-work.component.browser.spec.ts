import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import en from 'src/assets/i18n/en.json';
import { AgentModule } from '../../agent.module';
import { AgentState } from '../../constants/agent-state.enum';
import { AgentWorkView } from '../../entity/agent-work.entity';
import 'src/styles.scss';

const START = new Date('2026-12-27T10:00:00Z').getTime();
const MINUTE = 60_000;

const WORK: AgentWorkView = {
    number: 48,
    title: 'Fix login',
    link: '/project/1/issue/48',
    stages: [
        { stage: 'pickup', status: 'done' },
        { stage: 'implementation', status: 'active' }
    ],
    stage: 'implementation',
    elapsedMs: 12 * MINUTE,
    runningSince: null,
    reason: null
};

@Component({
    standalone: false,
    template: `
        @if (isShown()) {
            <div [style.width.px]="width()"><app-agent-work [work]="work()" /></div>
        }
    `
})
class HostComponent {
    public readonly work = signal<AgentWorkView | null>(null);
    public readonly isShown = signal(true);
    public readonly width = signal(220);
}

describe('AgentWorkComponent (browser)', () => {
    let fixture: ComponentFixture<HostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [AgentModule, RouterModule.forRoot([]), TranslateModule.forRoot()]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        vi.useFakeTimers({ now: START });
        fixture = TestBed.createComponent(HostComponent);
    });

    afterEach(() => vi.useRealTimers());

    function show(work: Partial<AgentWorkView> | null): void {
        fixture.componentInstance.work.set(work && { ...WORK, ...work });
        fixture.detectChanges();
    }

    function part(name: string): HTMLElement | null {
        return fixture.nativeElement.querySelector(`.agent-work__${name}`);
    }

    function parts(): (string | undefined)[] {
        const found: NodeListOf<HTMLElement> =
            fixture.nativeElement.querySelectorAll('.agent-work__part');
        return Array.from(found, item => item.textContent?.trim());
    }

    function separator(name: string): string {
        return getComputedStyle(part(name) as HTMLElement, '::before').content;
    }

    function time(): string | undefined {
        fixture.detectChanges();
        return part('time')?.textContent?.trim();
    }

    it('shows a dash without work', () => {
        show(null);
        const cell = fixture.nativeElement.querySelector('app-agent-work') as HTMLElement;
        expect(cell.textContent?.trim()).toBe('—');
    });

    it('links the task and shows its stages, stage and time', () => {
        show({});
        const link = part('title')?.querySelector('a');
        expect(link?.textContent?.trim()).toBe('#48 Fix login');
        expect(link?.getAttribute('href')).toBe('/project/1/issue/48');
        expect(fixture.nativeElement.querySelector('app-agent-stages-bar')).not.toBeNull();
        expect(part('stage')?.textContent?.trim()).toBe('Implementation');
        expect(time()).toBe('12m 00s');
        expect(part('reason')).toBeNull();
    });

    it('shows plain text without a link', () => {
        show({ link: null });
        expect(part('title')?.querySelector('a')).toBeNull();
        expect(part('title')?.textContent?.trim()).toBe('#48 Fix login');
    });

    it('leaves out the number of work that is not a task', () => {
        show({ number: null, title: 'Release notes 1.4' });
        expect(part('title')?.textContent?.trim()).toBe('Release notes 1.4');
    });

    it('adds the running stretch to the finished ones and ticks', () => {
        show({ runningSince: new Date(START - 3000).toISOString() });
        expect(time()).toBe('12m 03s');
        vi.advanceTimersByTime(2000);
        expect(time()).toBe('12m 05s');
    });

    it('does not count the wait for a person', () => {
        show({ elapsedMs: 0, runningSince: new Date(START).toISOString() });
        vi.advanceTimersByTime(12 * MINUTE);
        expect(time()).toBe('12m 00s');

        show({ elapsedMs: 12 * MINUTE, runningSince: null, reason: 'Waiting for approval' });
        vi.advanceTimersByTime(5 * 60 * MINUTE);
        expect(time()).toBe('12m 00s');

        show({ elapsedMs: 12 * MINUTE, runningSince: new Date(Date.now()).toISOString() });
        expect(time()).toBe('12m 00s');
        vi.advanceTimersByTime(1000);
        expect(time()).toBe('12m 01s');
    });

    it('does not go back when the server clock is ahead', () => {
        show({ runningSince: new Date(START + 5000).toISOString() });
        expect(time()).toBe('12m 00s');
    });

    it('leaves out an unknown time', () => {
        show({ elapsedMs: null, runningSince: null });
        expect(part('time')).toBeNull();
    });

    it('shortens a long title and reason instead of growing over the column', () => {
        show({
            title: 'Rewrite the whole notification delivery pipeline',
            reason: 'Asks which of the three payment providers to keep'
        });
        const cell = fixture.nativeElement.querySelector('app-agent-work') as HTMLElement;
        expect(cell.scrollWidth).toBeLessThanOrEqual(220);
        for (const line of [part('title'), part('reason')] as HTMLElement[]) {
            expect(line.scrollWidth).toBeGreaterThan(line.clientWidth);
            expect(getComputedStyle(line).textOverflow).toBe('ellipsis');
        }
    });

    it('stays inside a column narrower than its stage line', () => {
        fixture.componentInstance.width.set(110);
        show({ stage: 'implementation_plan', reason: 'Asks a question' });
        const cell = fixture.nativeElement.querySelector('app-agent-work') as HTMLElement;
        expect(cell.scrollWidth).toBeLessThanOrEqual(110);
    });

    it('gives up the reason before the stage name', () => {
        show({ stage: 'implementation' });
        const width = part('stage')?.getBoundingClientRect().width;
        show({ stage: 'implementation', reason: 'Asks which of the providers to keep' });
        expect(part('stage')?.getBoundingClientRect().width).toBe(width);
        expect(part('reason')?.clientWidth).toBeGreaterThan(0);
    });

    it('shows the project before the stage', () => {
        show({ project: 'Web shop' });
        expect(parts()).toEqual(['Web shop', 'Implementation', '12m 00s']);
        expect(separator('stage')).toBe('"·"');
        expect(separator('project')).toBe('none');
    });

    it('starts the line under the title with the state of the work', () => {
        show({ project: 'Web shop', state: AgentState.Waiting });
        expect(parts()).toEqual(['Needs you', 'Web shop', 'Implementation', '12m 00s']);
        const state = fixture.nativeElement.querySelector('app-agent-state') as HTMLElement;
        expect(state.classList).toContain('agent-state--waiting');
        expect(separator('project')).toBe('"·"');
    });

    it('leaves out the project, state and stage it does not know', () => {
        show({ project: null, state: null, stage: '', elapsedMs: null });
        expect(parts()).toEqual([]);
    });

    it('shortens a long project and keeps the state and the stage whole', () => {
        show({ stage: 'design', state: AgentState.Waiting, elapsedMs: null });
        const stage = part('stage')?.getBoundingClientRect().width;
        show({
            stage: 'design',
            state: AgentState.Waiting,
            elapsedMs: null,
            project: 'Customer portal of the northern region'
        });
        const project = part('project') as HTMLElement;
        const cell = fixture.nativeElement.querySelector('app-agent-work') as HTMLElement;
        const state = cell.querySelector('app-agent-state') as HTMLElement;
        expect(cell.scrollWidth).toBeLessThanOrEqual(220);
        expect(project.clientWidth).toBeGreaterThan(0);
        expect(project.scrollWidth).toBeGreaterThan(project.clientWidth);
        expect(getComputedStyle(project).textOverflow).toBe('ellipsis');
        expect(part('stage')?.getBoundingClientRect().width).toBeCloseTo(stage ?? 0, 0);
        expect(state.scrollWidth).toBeLessThanOrEqual(state.clientWidth + 1);
    });

    it('tells the whole title in a tooltip', () => {
        show({ title: 'Rewrite the whole notification delivery pipeline' });
        expect(part('title')?.getAttribute('title')).toBe(
            'Rewrite the whole notification delivery pipeline'
        );
    });

    it('keeps the timer only while the run is live and on screen', () => {
        show(null);
        const idle = vi.getTimerCount();
        const runningSince = new Date(START).toISOString();
        show({});
        expect(vi.getTimerCount()).toBe(idle);
        show({ runningSince });
        expect(vi.getTimerCount()).toBe(idle + 1);
        show({ runningSince: null });
        expect(vi.getTimerCount()).toBe(idle);
        show({ runningSince });
        fixture.componentInstance.isShown.set(false);
        fixture.detectChanges();
        expect(vi.getTimerCount()).toBe(idle);
    });
});
