import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { NEVER, Observable, of, throwError } from 'rxjs';
import en from 'src/assets/i18n/en.json';
import { User } from 'src/app/auth/model/user.model';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { Project } from 'src/app/project/model/project.model';
import { UserApi } from 'src/app/user/api/user.api.service';
import { isShown, overflowing, tableRows, textLines } from 'src/testing/layout';
import { smallTargets } from 'src/testing/touch';
import { page } from 'vitest/browser';
import { AgentOpsModule } from '../../agent-ops.module';
import { AgentFleetApi } from '../../api/agent-fleet.api.service';
import { AgentFleetItem, AgentFleetWork } from '../../model/agent-fleet.model';
import { AgentsPage } from './agents.page';
import 'src/styles.scss';
import 'src/tailwind.css';

const LONG_NAME = 'Continuous integration and documentation maintenance agent';
const LONG_TITLE = 'Rewrite the notification workflow '.padEnd(100, 'W');
const LONG_PROJECT = 'Customer portal of the northern region with a very long project name';

const USERS = [
    { idUser: 1, name: 'Coder', colorAvatarBg: '#112233', avatarInitials: 'CX' },
    { idUser: 2, name: 'Planner' },
    { idUser: 3, name: 'Builder' },
    { idUser: 4, name: 'Scout' },
    { idUser: 5, name: 'Tester' },
    { idUser: 6, name: LONG_NAME }
] as User[];

const PROJECTS = [
    { idProject: 1, name: 'RuRdesk' },
    { idProject: 2, name: LONG_PROJECT }
] as Project[];

function issue(idIssuePublic: number, issueTitle: string, idProject = 1): AgentFleetWork {
    return { idProject, idIssuePublic, issueTitle, releaseName: null, stage: 'design' };
}

function agent(idUserAgent: number, row: Partial<AgentFleetItem> = {}): AgentFleetItem {
    return { idUserAgent, state: 'idle', isBusy: false, waiting: [], working: null, ...row };
}

const THREE_WAITING = agent(1, {
    state: 'waiting',
    isBusy: true,
    waiting: [issue(31, 'First'), issue(32, 'Second'), issue(33, 'Third')],
    working: issue(40, 'Running')
});
const TWO_WAITING_BUSY = agent(2, {
    state: 'waiting',
    isBusy: true,
    waiting: [issue(51, 'Plan A'), issue(52, 'Plan B')]
});
const WORKING = agent(3, { state: 'working', isBusy: true, working: issue(60, 'Build it') });
const BUSY = agent(4, { state: 'working', isBusy: true });
const IDLE = agent(5);
const LONG = agent(6, {
    state: 'waiting',
    isBusy: true,
    waiting: [issue(1001, LONG_TITLE, 2), issue(1002, LONG_TITLE, 2)],
    working: issue(1003, LONG_TITLE, 2)
});

describe('AgentsPage (browser)', () => {
    let fixture: ComponentFixture<AgentsPage>;
    let load$: ReturnType<typeof vi.fn<() => Observable<AgentFleetItem[]>>>;

    async function render(
        fleet$: Observable<AgentFleetItem[]>,
        width = 1280
    ): Promise<HTMLElement> {
        await page.viewport(width, 800);
        load$ = vi.fn(() => fleet$);
        await TestBed.configureTestingModule({
            imports: [AgentOpsModule, RouterModule.forRoot([]), TranslateModule.forRoot()],
            providers: [
                { provide: AgentFleetApi, useValue: { load$ } },
                { provide: UserApi, useValue: { load$: () => of(USERS) } },
                { provide: ProjectContextStore, useValue: { projects: signal(PROJECTS) } }
            ]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        fixture = TestBed.createComponent(AgentsPage);
        fixture.detectChanges();
        return fixture.nativeElement;
    }

    function row(root: HTMLElement, name: string): HTMLTableRowElement {
        const found = tableRows(root).find(
            item => item.querySelector('.agent-cell__name')?.textContent?.trim() === name
        );
        expect(found, name).toBeDefined();
        return found as HTMLTableRowElement;
    }

    function titles(element: HTMLElement): (string | undefined)[] {
        return Array.from(element.querySelectorAll('.agent-work__title'), title =>
            title.textContent?.trim()
        );
    }

    function toggle(element: HTMLElement): HTMLButtonElement | null {
        return element.querySelector('[data-testid="agents-toggle"]');
    }

    function click(element: HTMLElement | null): void {
        element!.click();
        fixture.detectChanges();
    }

    /** The link of a shortened title reaches past the title, which hides the rest of it. */
    function overflowingBoxes(root: HTMLElement): string[] {
        return overflowing(root).filter(name => name !== 'a.');
    }

    afterEach(() => page.viewport(1280, 800));

    it('shows the name, state and work of every agent', async () => {
        const root = await render(of([IDLE, WORKING]));

        const headers = Array.from(root.querySelectorAll('th'), th => th.textContent?.trim());
        expect(headers).toEqual(['Agent', 'State', 'Current work']);
        expect(tableRows(root)).toHaveLength(2);
        const working = row(root, 'Builder');
        expect(working.cells[1].textContent?.trim()).toBe('Working');
        expect(titles(working)).toEqual(['#60 Build it']);
        expect(working.querySelector('a')?.getAttribute('href')).toBe('/project/1/issue/60');
        expect(working.cells[2].querySelector('app-agent-state')).toBeNull();
        const idle = row(root, 'Tester');
        expect(idle.cells[1].textContent?.trim()).toBe('Idle');
        expect(idle.cells[2].textContent?.trim()).toBe('—');
    });

    it('starts the table right under the heading', async () => {
        const root = await render(of([IDLE]));

        const heading = root.querySelector('.page-header')!.getBoundingClientRect();
        const table = root.querySelector('table')!.getBoundingClientRect();
        expect(table.top - heading.bottom).toBe(0);
    });

    it('shows the avatar of the agent', async () => {
        const root = await render(of([THREE_WAITING]));

        const avatar = row(root, 'Coder').querySelector('.initials-avatar') as HTMLElement;
        expect(avatar.textContent?.trim()).toBe('CX');
        expect(getComputedStyle(avatar).backgroundColor).toBe('rgb(17, 34, 51)');
    });

    it('keeps the name and the state on the line of the first task', async () => {
        const root = await render(of([THREE_WAITING]));
        const coder = row(root, 'Coder');
        click(toggle(coder));

        const middle = (element: Element | null) => {
            const box = element!.getBoundingClientRect();
            return box.top + box.height / 2;
        };
        const line = middle(coder.querySelector('.agent-work__title'));
        expect(Math.abs(middle(coder.querySelector('.agent-cell__name')) - line)).toBeLessThan(2);
        expect(Math.abs(middle(coder.querySelector('app-agent-state')) - line)).toBeLessThan(2);
    });

    it('offers nothing to expand for a single waiting task', async () => {
        const root = await render(
            of([agent(1, { state: 'waiting', waiting: [issue(31, 'First')] })])
        );

        expect(row(root, 'Coder').cells[1].textContent?.trim()).toBe('Needs you');
        expect(titles(row(root, 'Coder'))).toEqual(['#31 First']);
        expect(toggle(root)).toBeNull();
    });

    it('expands and collapses the waiting tasks without another request', async () => {
        const root = await render(of([THREE_WAITING, TWO_WAITING_BUSY]));
        const coder = row(root, 'Coder');

        expect(titles(coder)).toEqual(['#31 First', '#40 Running']);
        expect(toggle(coder)?.textContent?.trim()).toBe('+2 more');
        expect(toggle(coder)?.getAttribute('aria-expanded')).toBe('false');

        click(toggle(coder));
        expect(titles(coder)).toEqual(['#31 First', '#32 Second', '#33 Third', '#40 Running']);
        expect(toggle(coder)?.textContent?.trim()).toBe('Show less');
        expect(toggle(coder)?.getAttribute('aria-expanded')).toBe('true');
        expect(titles(row(root, 'Planner'))).toEqual(['#51 Plan A']);

        click(toggle(coder));
        expect(titles(coder)).toEqual(['#31 First', '#40 Running']);
        expect(load$).toHaveBeenCalledTimes(1);
    });

    it('tells the state of each task of an agent that needs a person', async () => {
        const root = await render(of([THREE_WAITING]));

        const states = row(root, 'Coder').cells[2].querySelectorAll('app-agent-state');
        expect(Array.from(states, state => state.textContent?.trim())).toEqual([
            'Needs you',
            'Working'
        ]);
    });

    it('says busy where the work is hidden', async () => {
        const root = await render(of([TWO_WAITING_BUSY, BUSY]));

        const hidden = row(root, 'Planner').querySelector('[data-testid="agents-hidden-work"]');
        expect(hidden?.querySelector('app-agent-state')?.textContent?.trim()).toBe('Working');
        expect(hidden?.textContent).toContain('busy');
        const busy = row(root, 'Scout');
        expect(busy.cells[1].textContent?.trim()).toBe('busy');
        expect(busy.cells[1].querySelector('.agent-state--working')).not.toBeNull();
        expect(busy.cells[2].textContent?.trim()).toBe('—');
    });

    it('names an agent it does not know by its number', async () => {
        const root = await render(of([agent(99)]));

        expect(root.querySelector('.agent-cell__name')?.textContent?.trim()).toBe('Agent 99');
    });

    it('explains an empty list', async () => {
        const root = await render(of([]));

        expect(root.querySelector('.ui-empty__title')?.textContent?.trim()).toBe('No agents yet');
        expect(root.querySelector('.ui-empty__text')?.textContent?.trim()).toBeTruthy();
        expect(root.querySelector('table')).toBeNull();
    });

    it('shows a loader until the data arrives', async () => {
        const root = await render(NEVER);

        expect(root.querySelector('ui-loader')).not.toBeNull();
        expect(root.querySelector('table, ui-empty')).toBeNull();
    });

    it('offers another attempt after a failure', async () => {
        const root = await render(throwError(() => new Error('down')));
        const failed = root.querySelector<HTMLElement>('[data-testid="agents-load-failed"]');
        expect(failed?.textContent).toContain('could not be loaded');

        load$.mockReturnValue(of([IDLE]));
        click(failed!.querySelector('button'));

        expect(root.querySelector('[data-testid="agents-load-failed"]')).toBeNull();
        expect(tableRows(root)).toHaveLength(1);
    });

    it('shortens long texts instead of growing over a narrow desktop', async () => {
        const root = await render(of([LONG, IDLE]), 1024);
        const long = row(root, LONG_NAME);
        click(toggle(long));

        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(1024);
        expect(overflowingBoxes(root)).toEqual([]);
        const title = long.querySelector<HTMLElement>('.agent-work__title')!;
        expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
        expect(isShown(root.querySelector('.page-header'))).toBe(true);
    });

    describe('on a phone', () => {
        it('fits the screen with long texts, collapsed and expanded', async () => {
            const root = await render(of([LONG, TWO_WAITING_BUSY, BUSY, IDLE]), 390);
            expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
            expect(overflowingBoxes(root)).toEqual([]);

            click(toggle(row(root, LONG_NAME)));
            expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
            expect(overflowingBoxes(root)).toEqual([]);
            expect(smallTargets(root, 44, 'button')).toEqual([]);
        });

        it('puts the work under the agent and leaves the title to the top bar', async () => {
            const root = await render(of([THREE_WAITING]), 390);
            const [name, state, work] = Array.from(row(root, 'Coder').cells);

            expect(state.getBoundingClientRect().top).toBeLessThan(
                name.getBoundingClientRect().bottom
            );
            expect(work.getBoundingClientRect().top).toBeGreaterThanOrEqual(
                name.getBoundingClientRect().bottom
            );
            expect(isShown(root.querySelector('.page-header'))).toBe(false);
            expect(isShown(root.querySelector('thead'))).toBe(false);
        });

        it('leaves out the work of an agent that has none to show', async () => {
            const root = await render(of([BUSY, IDLE]), 390);

            expect(textLines(row(root, 'Scout'))).toEqual(['SC', 'Scout', 'busy']);
            expect(textLines(row(root, 'Tester'))).toEqual(['TE', 'Tester', 'Idle']);
        });

        it('ends the state of every agent at the same edge', async () => {
            const root = await render(of([THREE_WAITING, BUSY, IDLE]), 390);
            const edges = tableRows(root).map(item =>
                Math.round((item as HTMLTableRowElement).cells[1].getBoundingClientRect().right)
            );

            expect(new Set(edges).size).toBe(1);
        });

        it('keeps the roles of a table', async () => {
            const root = await render(of([IDLE]), 390);

            expect(root.querySelector('table')?.getAttribute('role')).toBe('table');
            expect(
                root.querySelectorAll('thead[role="rowgroup"], tbody[role="rowgroup"]')
            ).toHaveLength(2);
            expect(root.querySelectorAll('tr[role="row"]')).toHaveLength(2);
            expect(root.querySelectorAll('td[role="cell"]')).toHaveLength(3);
            expect(root.querySelectorAll('th[role="columnheader"]')).toHaveLength(3);
        });
    });
});
