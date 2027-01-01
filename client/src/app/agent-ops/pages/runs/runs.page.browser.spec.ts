import { Location } from '@angular/common';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, RouterModule } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Subject, of } from 'rxjs';
import en from 'src/assets/i18n/en.json';
import { User } from 'src/app/auth/model/user.model';
import { HotkeyService } from 'src/app/core/command/hotkey.service';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { Project } from 'src/app/project/model/project.model';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeSubject } from 'src/app/shared/notice/constant/notice-subject.enum';
import { Notice } from 'src/app/shared/notice/model/notice.model';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { UserApi } from 'src/app/user/api/user.api.service';
import { finishedRun, listedRun } from 'src/testing/agent-run-list.fixture';
import { isShown, overflowing, tableRows, textLines } from 'src/testing/layout';
import { smallTargets } from 'src/testing/touch';
import { page, userEvent } from 'vitest/browser';
import { AgentOpsModule } from '../../agent-ops.module';
import { AgentRunListApi } from '../../api/agent-run-list.api.service';
import { RunFilter } from '../../entity/run-filter.entity';
import {
    AgentRunListItem,
    AgentRunListNotice,
    AgentRunListPage
} from '../../model/agent-run-list.model';
import { RunsPage } from './runs.page';
import 'src/styles.scss';
import 'src/tailwind.css';

const LONG = 'Rewrite the notification workflow of the customer portal '.repeat(3);

const USERS = [
    { idUser: 5, name: 'Coder', isAgent: true, colorAvatarBg: '#112233', avatarInitials: 'CX' },
    { idUser: 6, name: 'Planner', isAgent: true },
    { idUser: 7, name: 'Jane' }
] as User[];
const PROJECTS = [
    { idProject: 1, name: 'RuRdesk', color: '#14532d' },
    { idProject: 2, name: 'Web shop' }
] as Project[];

const ACTIVE = [listedRun(9), listedRun(8), listedRun(7)];

@Component({ template: '', standalone: false })
class OtherPage {}

interface Call {
    filter: RunFilter;
    cursor: string | null;
    response: Subject<AgentRunListPage>;
}

describe('RunsPage (browser)', () => {
    let harness: RouterTestingHarness;
    let fixture: ComponentFixture<unknown>;
    let root: HTMLElement;
    let calls: Call[];
    let agentRunList$: Subject<Notice<AgentRunListNotice>>;
    let opened$: Subject<void>;

    async function open(url = '/agents/runs', width = 1280): Promise<void> {
        await page.viewport(width, 800);
        calls = [];
        agentRunList$ = new Subject();
        opened$ = new Subject();
        const loadPage$ = (filter: RunFilter, cursor: string | null) => {
            const response = new Subject<AgentRunListPage>();
            calls.push({ filter, cursor, response });
            return response;
        };
        TestBed.configureTestingModule({
            declarations: [OtherPage],
            imports: [
                AgentOpsModule,
                RouterModule.forRoot([
                    { path: 'agents/runs', component: RunsPage },
                    { path: '**', component: OtherPage }
                ]),
                TranslateModule.forRoot()
            ],
            providers: [
                { provide: AgentRunListApi, useValue: { loadPage$ } },
                { provide: NoticeService, useValue: { agentRunList$, opened$ } },
                { provide: UserApi, useValue: { load$: () => of(USERS) } },
                { provide: ProjectContextStore, useValue: { projects: signal(PROJECTS) } }
            ]
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        TestBed.inject(HotkeyService).start();
        harness = await RouterTestingHarness.create();
        fixture = harness.fixture;
        fixture.nativeElement.style.height = '800px';
        await harness.navigateByUrl(url);
        root = fixture.nativeElement;
        await settle();
    }

    async function settle(): Promise<void> {
        await fixture.whenStable();
        fixture.detectChanges();
    }

    async function answer(items: AgentRunListItem[], nextCursor: string | null = null) {
        const { response } = calls[calls.length - 1];
        response.next({ items, nextCursor });
        response.complete();
        await settle();
    }

    async function receive(runs: AgentRunListItem[], idsRemoved: number[] = []): Promise<void> {
        agentRunList$.next({
            subject: NoticeSubject.AgentRunList,
            action: NoticeAction.Update,
            payload: { runs, idsRemoved }
        });
        await settle();
    }

    const byId = (id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);

    async function click(element: Element | null | undefined): Promise<void> {
        (element as HTMLElement).click();
        await settle();
    }

    const button = (id: string) => byId(id)!.querySelector('button');

    const view = (name: string) =>
        Array.from(byId('runs-view')!.querySelectorAll('button')).find(
            item => item.textContent?.trim() === name
        );

    /** The text without avatars. */
    const label = (element: Element | null): string => {
        const copy = element?.cloneNode(true) as Element | undefined;
        copy?.querySelectorAll('[aria-hidden="true"]').forEach(part => part.remove());
        return copy?.textContent?.trim() ?? '';
    };

    async function choose(filter: string, option: string): Promise<void> {
        await click(byId(`runs-filter-${filter}`)!.querySelector('.ui-select-trigger'));
        await click(
            Array.from(document.querySelectorAll('[role="option"]')).find(
                item => label(item) === option
            )
        );
    }

    const chosen = (filter: string) =>
        label(
            byId(`runs-filter-${filter}`)!.querySelector(
                '.ui-select-trigger__value, .ui-select-trigger'
            )
        );

    const titles = () =>
        Array.from(root.querySelectorAll('[data-testid="run-link"]'), item =>
            item.textContent?.trim()
        );

    async function press(...keys: string[]): Promise<void> {
        for (const key of keys) {
            await userEvent.keyboard(key);
            await settle();
        }
    }

    const focused = () => document.activeElement?.textContent?.trim();

    it('shows the runs with their agent, state, stage, time and cost', async () => {
        await open();
        expect(root.querySelector('ui-loader')).not.toBeNull();
        await answer([
            listedRun(9, { issueTitle: 'Runs' }),
            listedRun(8, { idUserAgent: 66, state: 'paused', waitReason: null, costUsd: null })
        ]);

        const [first, second] = tableRows(root);
        expect(textLines(first)).toEqual([
            '#109 Runs',
            'RuRdesk',
            'CX',
            'Coder',
            'Waiting for approval',
            'Design',
            '1m 00s\t$1.42'
        ]);
        expect(first.querySelector('a')?.getAttribute('href')).toBe('/project/1/issue/109');
        expect(textLines(second)).toContain('Agent 66');
        expect(second.querySelector('.runs__cost')?.textContent?.trim()).toBe('—');
        expect(root.querySelectorAll('thead th')).toHaveLength(6);
    });

    it('leaves a run that cannot be opened without a link and names an untitled chat', async () => {
        await open();
        const chat = { kind: 'chat', idIssuePublic: null, issueTitle: null, idProject: null };
        await answer([
            listedRun(9, { ...chat, idConversation: 7 }),
            listedRun(8, { ...chat, kind: 'report', conversationTitle: 'Costs of June' })
        ]);
        expect(titles()).toEqual(['New conversation', 'Costs of June']);
        expect(root.querySelectorAll('a[data-testid="run-link"]')).toHaveLength(1);
    });

    /** The link of a shortened title reaches past the title, which hides the rest of it. */
    it.each([1280, 1024, 390])('fits the screen with long texts at %d px', async width => {
        await open('/agents/runs', width);
        await answer([
            listedRun(9, {
                issueTitle: LONG,
                stage: 'implementation_plan',
                elapsedMs: 7_500_000,
                isStale: true
            }),
            listedRun(8, { issueTitle: 'W'.repeat(120), waitReason: 'pr_closed' })
        ]);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
        expect(
            overflowing(root.querySelector('table')!).filter(name => name !== 'a.runs__link')
        ).toEqual([]);
    });

    it('moves the stage under the name on a narrower screen', async () => {
        await open('/agents/runs', 1024);
        await answer([listedRun(9)]);
        expect(isShown(root.querySelector('th.runs__stage'))).toBe(false);
        expect(textLines(tableRows(root)[0]).slice(0, 2)).toEqual([
            '#109 Task 9',
            'RuRdesk Design'
        ]);
    });

    it('is a list on a phone: the run, its state and a line about the agent', async () => {
        await open('/agents/runs', 390);
        await answer([listedRun(9)], 'c9');
        const row = tableRows(root)[0];
        expect(textLines(row).join(' ')).toBe(
            '#109 Task 9 RuRdesk Waiting for approval Coder Design 1m 00s'
        );
        expect(isShown(root.querySelector('.runs__cost'))).toBe(false);
        expect(isShown(root.querySelector('h2'))).toBe(false);
        expect(smallTargets(root, 44, 'button')).toEqual([]);
    });

    it('explains an empty list', async () => {
        await open();
        await answer([]);
        expect(root.textContent).toContain('No active runs');
        await click(view('Finished'));
        await answer([]);
        expect(root.textContent).toContain('No finished runs yet');
    });

    it('offers another attempt after each failure', async () => {
        await open();
        calls[0].response.error(new Error('down'));
        await settle();
        await click(button('runs-retry'));
        await answer(ACTIVE, 'c7');

        await click(button('runs-more'));
        expect(calls[2].cursor).toBe('c7');
        calls[2].response.error(new Error('down'));
        await settle();
        expect(titles()).toHaveLength(3);
        expect(root.textContent).toContain('More runs could not be loaded.');
        await click(button('runs-more'));
        await answer([listedRun(6)]);
        expect(titles()).toHaveLength(4);
        expect(byId('runs-more')).toBeNull();

        opened$.next();
        calls[4].response.error(new Error('down'));
        await settle();
        expect(titles()).toHaveLength(4);
        await click(button('runs-refresh'));
        await answer([listedRun(12)]);
        expect(titles()).toEqual(['#112 Task 12']);
    });

    it('changes a run by itself without a request', async () => {
        await open();
        await answer(ACTIVE);
        await receive([listedRun(10), listedRun(8, { issueTitle: 'Renamed' })], [7]);
        expect(titles()).toEqual(['#110 Task 10', '#109 Task 9', '#108 Renamed']);
        expect(calls).toHaveLength(1);
    });

    describe('address', () => {
        it('reads the view and the filter of a link', async () => {
            await open('/agents/runs?view=finished&agent=5&project=2&state=failed&kind=issue');
            expect(calls).toHaveLength(1);
            expect(calls[0].filter).toEqual({
                view: 'finished',
                idUserAgent: 5,
                idProject: 2,
                state: 'failed',
                kind: 'issue'
            });
            expect(['agent', 'project', 'state', 'kind'].map(chosen)).toEqual([
                'Coder',
                'Web shop',
                'Failed',
                'Tasks'
            ]);
            expect(view('Finished')?.getAttribute('aria-pressed')).toBe('true');
        });

        it('names an agent and a project it does not know by their numbers', async () => {
            await open('/agents/runs?agent=55&project=66');
            expect(chosen('agent')).toBe('Agent #55');
            expect(chosen('project')).toBe('Project #66');
        });

        it('offers only the agents among the users and the states of the view', async () => {
            await open();
            await click(byId('runs-filter-agent')!.querySelector('.ui-select-trigger'));
            const options = () => Array.from(document.querySelectorAll('[role="option"]'), label);
            expect(options()).toEqual(['All agents', 'Coder', 'Planner']);
            await press('{Escape}');
            await click(byId('runs-filter-state')!.querySelector('.ui-select-trigger'));
            expect(options()).toEqual([
                'All states',
                'Working',
                'Queued',
                'Needs you',
                'Paused',
                'Task closed'
            ]);
            await press('{Escape}');
        });

        it('shows the avatars of agents and projects and the colours of states', async () => {
            await open('/agents/runs?agent=5');
            const trigger = (filter: string) =>
                byId(`runs-filter-${filter}`)!.querySelector<HTMLElement>('.ui-select-trigger')!;
            const colours = async (filter: string, selector: string) => {
                await click(trigger(filter));
                const found = Array.from(
                    document.querySelectorAll(`[role="option"] ${selector}`),
                    item => getComputedStyle(item).backgroundColor
                );
                await press('{Escape}');
                return found;
            };
            expect(trigger('agent').querySelector('.initials-avatar')?.textContent?.trim()).toBe(
                'CX'
            );
            expect(await colours('agent', '.initials-avatar')).toHaveLength(2);
            const primary = document.createElement('i');
            primary.style.backgroundColor = 'var(--ui-color-primary)';
            document.body.append(primary);
            expect(await colours('project', 'app-project-avatar .tile')).toEqual([
                'rgb(20, 83, 45)',
                getComputedStyle(primary).backgroundColor
            ]);
            expect(getComputedStyle(primary).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
            primary.remove();
            const stateColours = await colours('state', '.agent-state__dot');
            expect(stateColours[0]).toBe('rgb(2, 132, 199)');
            expect(stateColours[2]).toBe('rgb(217, 119, 6)');
            await choose('project', 'RuRdesk');
            await choose('state', 'Working');
            const heights = ['agent', 'project', 'state', 'kind'].map(
                filter => trigger(filter).offsetHeight
            );
            expect(new Set(heights).size).toBe(1);
        });

        it('changes the filter without a step in the history, the view with one', async () => {
            await open('/other');
            await harness.navigateByUrl('/agents/runs');
            const location = TestBed.inject(Location);
            const router = TestBed.inject(Router);
            router.setUpLocationChangeListener();
            await choose('agent', 'Coder');
            await choose('state', 'Paused');
            expect(router.url).toBe('/agents/runs?agent=5&state=paused');
            expect(calls.at(-1)?.filter).toMatchObject({ idUserAgent: 5, state: 'paused' });

            await click(view('Finished'));
            expect(router.url).toBe('/agents/runs?view=finished&agent=5');

            location.back();
            await vi.waitFor(() => expect(router.url).toBe('/agents/runs?agent=5&state=paused'));
            await settle();
            expect(calls.at(-1)?.filter).toMatchObject({ view: 'active', state: 'paused' });
            location.back();
            await vi.waitFor(() => expect(router.url).toBe('/other'));
        });

        it('says that nothing matches and clears the filter but not the view', async () => {
            await open('/agents/runs?view=finished&agent=5&state=failed');
            await answer([]);
            expect(root.textContent).toContain('No runs match the filters');
            await click(root.querySelector('ui-empty button'));
            expect(TestBed.inject(Router).url).toBe('/agents/runs?view=finished');
            await answer([finishedRun(1, '2026-12-30T10:00:00Z')]);
            expect(titles()).toHaveLength(1);
            expect(byId('runs-clear')).toBeNull();
        });

        it('offers the next page instead of an empty state when all the shown runs are gone', async () => {
            await open('/agents/runs?state=waiting');
            await answer([listedRun(9)], 'c9');
            await receive([listedRun(9, { state: 'working' })]);
            expect(titles()).toEqual([]);
            expect(root.querySelector('ui-empty')).toBeNull();
            expect(byId('runs-more')).not.toBeNull();
        });
    });

    describe('keyboard', () => {
        it('moves between the runs and opens the focused one', async () => {
            await open();
            await answer(ACTIVE);
            await press('j');
            expect(focused()).toBe('#109 Task 9');
            await press('j', '{ArrowDown}', 'j');
            expect(focused()).toBe('#107 Task 7');
            await press('k', '{ArrowUp}', 'k');
            expect(focused()).toBe('#109 Task 9');
            const row = tableRows(root)[0].querySelector('td') as HTMLElement;
            const other = tableRows(root)[1].querySelector('td') as HTMLElement;
            expect(getComputedStyle(row).backgroundColor).not.toBe(
                getComputedStyle(other).backgroundColor
            );

            await press('{Enter}');
            await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/project/1/issue/109'));
        });

        it('does nothing on Enter at a run without a link', async () => {
            await open();
            await answer([
                listedRun(9, { kind: 'report', idIssuePublic: null, issueTitle: 'Costs' })
            ]);
            await press('j');
            expect(focused()).toBe('Costs');
            await press('{Enter}');
            expect(TestBed.inject(Router).url).toBe('/agents/runs');
        });

        it('goes on from the place of a run that is gone', async () => {
            await open();
            await answer(ACTIVE);
            await press('j', 'j');
            await receive([listedRun(10)]);
            await receive([], [8]);
            await press('j');
            expect(focused()).toBe('#107 Task 7');

            await press('k');
            expect(focused()).toBe('#109 Task 9');
            await receive([], [9]);
            await press('k');
            expect(focused()).toBe('#110 Task 10');
        });

        it('leaves the keys to an open filter', async () => {
            await open();
            await answer(ACTIVE);
            const trigger =
                byId('runs-filter-agent')!.querySelector<HTMLElement>('.ui-select-trigger')!;
            trigger.focus();
            await press('{ArrowDown}');
            expect(document.activeElement).toBe(trigger);
            expect(trigger.getAttribute('aria-expanded')).toBe('true');
            await press('j', 'k', '{ArrowDown}');
            expect(document.activeElement).toBe(trigger);
            await press('{Escape}', 'j');
            expect(focused()).toBe('#109 Task 9');
        });
    });
});
