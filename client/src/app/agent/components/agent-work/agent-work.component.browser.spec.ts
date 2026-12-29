import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import en from 'src/assets/i18n/en.json';
import { smallTargets } from 'src/testing/touch';
import { page } from 'vitest/browser';
import { AgentModule } from '../../agent.module';
import { AgentState } from '../../constants/agent-state.enum';
import { AgentWorkView } from '../../entity/agent-work.entity';
import 'src/styles.scss';

const START = new Date('2026-12-27T10:00:00Z').getTime();
const MINUTE = 60_000;

const REASONS = Object.values(en.AGENT.WORK.REASON);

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

    function hint(): HTMLButtonElement | null {
        return fixture.nativeElement.querySelector('button.agent-work__hint');
    }

    function tooltip(): string | undefined {
        vi.advanceTimersByTime(200);
        return document.querySelector('.ui-tooltip')?.textContent?.trim();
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
        expect(part('status')).toBeNull();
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

    it('shortens a long title instead of growing over the column', () => {
        show({ title: 'Rewrite the whole notification delivery pipeline' });
        const cell = fixture.nativeElement.querySelector('app-agent-work') as HTMLElement;
        const title = part('title') as HTMLElement;
        expect(cell.scrollWidth).toBeLessThanOrEqual(220);
        expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
        expect(getComputedStyle(title).textOverflow).toBe('ellipsis');
    });

    it('shows the whole reason, above the rest where both do not fit', () => {
        const project = 'Customer portal of the northern region';
        for (const reason of REASONS) {
            show({
                project,
                stage: 'implementation_plan',
                state: AgentState.Waiting,
                reason,
                hint: 'AGENT.WORK.HINT.ANSWER'
            });
            const status = part('status') as HTMLElement;
            expect(status.textContent?.trim()).toBe(reason);
            expect(status.scrollWidth, reason).toBeLessThanOrEqual(status.clientWidth);
            expect(status.getBoundingClientRect().right).toBeLessThanOrEqual(
                part('meta')!.getBoundingClientRect().right
            );
            expect(part('stage')!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
                status.getBoundingClientRect().bottom
            );
        }
    });

    it('keeps everything about the work on one line where it fits', () => {
        fixture.componentInstance.width.set(700);
        show({
            project: 'Web shop',
            state: AgentState.Waiting,
            reason: 'AGENT.WORK.REASON.APPROVAL',
            hint: 'AGENT.WORK.HINT.APPROVAL'
        });

        const middle = (element: HTMLElement) => {
            const box = element.getBoundingClientRect();
            return box.top + box.height / 2;
        };
        expect(Math.abs(middle(part('status')!) - middle(part('stage')!))).toBeLessThan(2);
    });

    it('tells the reason instead of the state, in its colour', () => {
        show({ state: AgentState.Failed, reason: 'AGENT.WORK.REASON.FAILED' });
        const state = part('status')?.querySelector('app-agent-state') as HTMLElement;
        expect(state.textContent?.trim()).toBe('Run failed');
        expect(state.classList).toContain('agent-state--failed');
    });

    it('is quiet about a reason that does not stop the agent', () => {
        show({ state: null, reason: 'AGENT.WORK.REASON.MERGE' });
        const state = part('status')?.querySelector('app-agent-state') as HTMLElement;
        expect(state.textContent?.trim()).toBe('Waiting for merge');
        expect(state.classList).toContain('agent-state--idle');
    });

    it('tells only the state of private work', () => {
        show({
            number: null,
            title: '',
            link: null,
            stage: '',
            stages: [],
            elapsedMs: null,
            state: AgentState.Working,
            isPrivate: true
        });
        expect(part('title')?.textContent?.trim()).toBe('Private work');
        expect(part('title')?.querySelector('svg')).not.toBeNull();
        expect(part('title')?.querySelector('a')).toBeNull();
        expect(part('meta')?.textContent?.trim()).toBe('Working');

        part('private')!.dispatchEvent(new FocusEvent('focus'));
        expect(tooltip()).toBe(en.AGENT.WORK.PRIVATE_HINT);
        part('private')!.dispatchEvent(new FocusEvent('blur'));
    });

    it('lines up the lock and the text of private work with its state', () => {
        show({ number: null, title: '', link: null, state: AgentState.Working, isPrivate: true });
        const box = (element: Element | null) => element!.getBoundingClientRect();
        const textLeft = (element: Element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
            while (text.nextNode()) {
                if (text.currentNode.textContent?.trim()) {
                    range.selectNodeContents(text.currentNode);
                }
            }
            return range.getBoundingClientRect().left;
        };
        const lock = box(part('private')!.querySelector('svg'));
        const dot = box(fixture.nativeElement.querySelector('.agent-state__dot'));
        const state = fixture.nativeElement.querySelector('app-agent-state') as HTMLElement;

        expect(lock.left + lock.width / 2).toBeCloseTo(dot.left + dot.width / 2, 0);
        expect(Math.abs(textLeft(part('private')!) - textLeft(state))).toBeLessThan(1);
    });

    it('has no hint without one', () => {
        show({ reason: 'AGENT.WORK.REASON.MERGE' });
        expect(hint()).toBeNull();
    });

    it('tells what to do on hover and on focus until Escape', () => {
        show({
            reason: 'AGENT.WORK.REASON.ANSWER',
            hint: 'AGENT.WORK.HINT.ANSWER',
            agent: 'Coder'
        });
        const text = 'Open the task, answer in a comment, then select “Send to Coder”.';
        const button = hint()!;
        expect(button.getAttribute('aria-label')).toBe('What to do');
        expect(tooltip()).toBeUndefined();

        button.dispatchEvent(new MouseEvent('mouseenter'));
        expect(tooltip()).toBe(text);
        button.dispatchEvent(new MouseEvent('mouseleave'));
        expect(tooltip()).toBeUndefined();

        button.dispatchEvent(new FocusEvent('focus'));
        expect(tooltip()).toBe(text);
        button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(tooltip()).toBeUndefined();
    });

    it('keeps the hint of a tap open', () => {
        show({ reason: 'AGENT.WORK.REASON.FAILED', hint: 'AGENT.WORK.HINT.FAILED' });
        const button = hint()!;
        button.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch' }));
        button.dispatchEvent(new MouseEvent('mouseenter'));
        expect(tooltip()).toBe('Open the task and follow the steps shown with the error.');
        button.dispatchEvent(new MouseEvent('mouseleave'));
        expect(tooltip()).toBeDefined();
        button.dispatchEvent(new FocusEvent('blur'));
        expect(tooltip()).toBeUndefined();
    });

    it('calls an agent without a name the agent in the hint', () => {
        show({ reason: 'AGENT.WORK.REASON.MERGE', hint: 'AGENT.WORK.HINT.MERGE', agent: null });
        hint()!.dispatchEvent(new FocusEvent('focus'));
        expect(tooltip()).toContain('“Send to the agent”');
        hint()!.dispatchEvent(new FocusEvent('blur'));
    });

    it('is easy to tap on a phone without a higher line', async () => {
        const tap = { reason: 'AGENT.WORK.REASON.MERGE', hint: 'AGENT.WORK.HINT.MERGE' };
        show(tap);
        const height = part('status')?.getBoundingClientRect().height ?? 0;
        await page.viewport(390, 800);
        try {
            expect(hint()).not.toBeNull();
            expect(smallTargets(fixture.nativeElement, 44, 'button')).toEqual([]);
            expect(part('status')?.getBoundingClientRect().height).toBeCloseTo(height, 0);
        } finally {
            await page.viewport(1280, 800);
        }
    });

    it('quietly marks running work that does not respond', () => {
        show({ project: 'Customer portal of the northern region' });
        expect(part('stale')).toBeNull();

        show({ project: 'Customer portal of the northern region', isStale: true });
        const stale = part('stale') as HTMLElement;
        const cell = fixture.nativeElement.querySelector('app-agent-work') as HTMLElement;
        expect(stale.textContent?.trim()).toBe('Not responding');
        expect(stale.querySelector('svg')).not.toBeNull();
        expect(getComputedStyle(stale).color).toBe(getComputedStyle(part('stage')!).color);
        expect(stale.scrollWidth).toBeLessThanOrEqual(stale.clientWidth + 1);
        expect(stale.getBoundingClientRect().right).toBeLessThanOrEqual(
            cell.getBoundingClientRect().right
        );
    });

    it('stays inside a column narrower than its stage line', () => {
        fixture.componentInstance.width.set(110);
        show({ stage: 'implementation_plan', reason: 'Asks a question' });
        const cell = fixture.nativeElement.querySelector('app-agent-work') as HTMLElement;
        expect(cell.scrollWidth).toBeLessThanOrEqual(110);
    });

    it('shows the project before the stage', () => {
        show({ project: 'Web shop' });
        expect(parts()).toEqual(['Web shop', 'Implementation', '12m 00s']);
        expect(separator('stage')).toBe('"·"');
        expect(separator('project')).toBe('none');
    });

    it('starts the line under the title with the state of the work', () => {
        show({ project: 'Web shop', state: AgentState.Waiting });
        expect(part('status')?.textContent?.trim()).toBe('Needs you');
        expect(parts()).toEqual(['Web shop', 'Implementation', '12m 00s']);
        const state = fixture.nativeElement.querySelector('app-agent-state') as HTMLElement;
        expect(state.classList).toContain('agent-state--waiting');
        expect(separator('project')).toBe('none');
    });

    it('leaves out the project, state and stage it does not know', () => {
        show({ project: null, state: null, stage: '', elapsedMs: null });
        expect(parts()).toEqual([]);
    });

    it('shortens a long project and keeps the state and the stage whole', () => {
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
        expect(part('stage')!.scrollWidth).toBeLessThanOrEqual(part('stage')!.clientWidth);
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
