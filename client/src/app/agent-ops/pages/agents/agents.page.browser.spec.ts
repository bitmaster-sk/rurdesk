import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import {
    TranslateLoader,
    TranslateModule,
    TranslateService,
    TranslationObject
} from '@ngx-translate/core';
import { format } from 'date-fns';
import { NEVER, Observable, Subject, of, config as rxConfig, throwError } from 'rxjs';
import en from 'src/assets/i18n/en.json';
import { User } from 'src/app/auth/model/user.model';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { Project } from 'src/app/project/model/project.model';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeSubject } from 'src/app/shared/notice/constant/notice-subject.enum';
import { Notice } from 'src/app/shared/notice/model/notice.model';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { UserApi } from 'src/app/user/api/user.api.service';
import { UiToastService } from 'src/app/ui/service/ui-toast.service';
import { isShown, overflowing, tableRows, textLines } from 'src/testing/layout';
import { smallTargets } from 'src/testing/touch';
import { page } from 'vitest/browser';
import { AgentOpsModule } from '../../agent-ops.module';
import { AgentActivityApi } from '../../api/agent-activity.api.service';
import { AgentFleetApi } from '../../api/agent-fleet.api.service';
import { AgentActivityPage } from '../../model/agent-activity.model';
import { AgentFleetItem, AgentFleetNotice, AgentFleetWork } from '../../model/agent-fleet.model';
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

function issue(
    idIssuePublic: number,
    issueTitle: string,
    work: Partial<AgentFleetWork> = {}
): AgentFleetWork {
    return {
        idProject: 1,
        idIssuePublic,
        issueTitle,
        idRelease: null,
        releaseName: null,
        idConversation: null,
        conversationTitle: null,
        idReport: null,
        reportName: null,
        stage: 'design',
        elapsedMs: 0,
        runningSince: null,
        isStale: false,
        waitReason: null,
        ...work
    };
}

const APPROVAL = { waitReason: 'approval' };
const LONG_WORK = { idProject: 2, stage: 'implementation_plan', elapsedMs: 7_500_000 };

function agent(idUserAgent: number, row: Partial<AgentFleetItem> = {}): AgentFleetItem {
    return {
        idUserAgent,
        state: 'idle',
        offlineSince: null,
        isBusy: false,
        queueCount: 0,
        waiting: [],
        failed: [],
        working: null,
        isHiddenWaiting: false,
        isHiddenFailed: false,
        ...row
    };
}

const THREE_WAITING = agent(1, {
    state: 'waiting',
    isBusy: true,
    waiting: [
        issue(31, 'First', APPROVAL),
        issue(32, 'Second', APPROVAL),
        issue(33, 'Third', APPROVAL)
    ],
    working: issue(40, 'Running')
});
const TWO_WAITING_BUSY = agent(2, {
    state: 'waiting',
    isBusy: true,
    waiting: [issue(51, 'Plan A', APPROVAL), issue(52, 'Plan B', APPROVAL)]
});
const WORKING = agent(3, { state: 'working', isBusy: true, working: issue(60, 'Build it') });
const BUSY = agent(4, { state: 'working', isBusy: true });
const IDLE = agent(5);
const IDLE_SCOUT = agent(4);
const LONG = agent(6, {
    state: 'failed',
    isBusy: true,
    queueCount: 12,
    failed: [issue(1000, LONG_TITLE, LONG_WORK)],
    waiting: [
        issue(1001, LONG_TITLE, { ...LONG_WORK, waitReason: 'answer' }),
        issue(1002, LONG_TITLE, { ...LONG_WORK, waitReason: 'approval' }),
        issue(1003, LONG_TITLE, { ...LONG_WORK, waitReason: 'pr_closed' }),
        issue(1004, LONG_TITLE, { ...LONG_WORK, waitReason: 'merge' })
    ],
    working: issue(1005, LONG_TITLE, { ...LONG_WORK, isStale: true })
});
const FAILED = agent(1, {
    state: 'failed',
    isBusy: true,
    failed: [issue(21, 'Broken'), issue(22, 'Broken too')],
    waiting: [issue(31, 'First', APPROVAL), issue(32, 'Second', APPROVAL)],
    working: issue(40, 'Running')
});
const MERGING = agent(2, {
    state: 'working',
    isBusy: true,
    waiting: [issue(70, 'Merge me', { waitReason: 'merge' })],
    working: issue(71, 'Next task')
});
const OFFLINE_SINCE = new Date();
const OFFLINE = agent(3, {
    state: 'offline',
    offlineSince: OFFLINE_SINCE.toISOString(),
    failed: [issue(21, 'Broken')]
});
const QUEUED = agent(5, { state: 'queued', queueCount: 2 });
const ACTIVITY: AgentActivityPage = {
    items: [
        {
            idEvent: 9,
            createdAt: new Date().toISOString(),
            type: 'started',
            stage: 'design',
            idUserAgent: 1,
            idUser: null,
            idProject: 1,
            idIssuePublic: 31,
            issueTitle: 'First',
            idRelease: null,
            releaseName: null
        }
    ],
    nextCursor: null
};

describe('AgentsPage (browser)', () => {
    let fixture: ComponentFixture<AgentsPage>;
    let agentFleet$: Subject<Notice<AgentFleetNotice>>;
    let load$: ReturnType<typeof vi.fn<() => Observable<AgentFleetItem[]>>>;
    const loadPage$ = vi.fn(() => of(ACTIVITY));

    async function render(
        fleet$: Observable<AgentFleetItem[]>,
        width = 1280,
        translations$?: Observable<TranslationObject>,
        users = USERS
    ): Promise<HTMLElement> {
        await page.viewport(width, 800);
        load$ = vi.fn(() => fleet$);
        agentFleet$ = new Subject();
        await TestBed.configureTestingModule({
            imports: [
                AgentOpsModule,
                RouterModule.forRoot([]),
                translations$
                    ? TranslateModule.forRoot({
                          fallbackLang: 'en',
                          loader: {
                              provide: TranslateLoader,
                              useValue: { getTranslation: () => translations$ }
                          }
                      })
                    : TranslateModule.forRoot()
            ],
            providers: [
                { provide: AgentFleetApi, useValue: { load$ } },
                {
                    provide: NoticeService,
                    useValue: { agentFleet$, agentActivity$: new Subject(), opened$: new Subject() }
                },
                { provide: AgentActivityApi, useValue: { loadPage$ } },
                { provide: UserApi, useValue: { load$: () => of(users) } },
                { provide: ProjectContextStore, useValue: { projects: signal(PROJECTS) } }
            ]
        }).compileComponents();
        if (!translations$) {
            const translate = TestBed.inject(TranslateService);
            translate.setTranslation('en', en);
            translate.use('en');
        }
        fixture = TestBed.createComponent(AgentsPage);
        fixture.detectChanges();
        return fixture.nativeElement;
    }

    function receive(...agents: AgentFleetItem[]): void {
        agentFleet$.next({
            subject: NoticeSubject.AgentFleet,
            action: NoticeAction.Update,
            payload: { isFull: false, agents, idsRemoved: [] }
        });
        fixture.detectChanges();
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
        return overflowing(root.querySelector('table')!).filter(name => name !== 'a.');
    }

    function filterButtons(root: HTMLElement): HTMLButtonElement[] {
        return Array.from(root.querySelectorAll('[data-testid="agents-filter"] button'));
    }

    function filterBy(root: HTMLElement, label: string): HTMLButtonElement {
        const button = filterButtons(root).find(item => item.textContent?.includes(label));
        click(button ?? null);
        return button!;
    }

    function names(root: HTMLElement): (string | undefined)[] {
        return Array.from(root.querySelectorAll('.agent-cell__name'), name =>
            name.textContent?.trim()
        );
    }

    function reasons(element: HTMLElement): (string | undefined)[] {
        return Array.from(element.querySelectorAll('.agent-work__status'), reason =>
            reason.textContent?.trim()
        );
    }

    function summary(root: HTMLElement): HTMLElement | null {
        return root.querySelector('[data-testid="agents-summary"]');
    }

    /** Shows the tooltip of a button the way the keyboard does. */
    async function tooltipOf(button: Element | null): Promise<string | undefined> {
        button!.dispatchEvent(new FocusEvent('focus'));
        await expect.poll(() => document.querySelector('.ui-tooltip')).not.toBeNull();
        const text = document.querySelector('.ui-tooltip')?.textContent?.trim();
        button!.dispatchEvent(new FocusEvent('blur'));
        return text;
    }

    function messages(root: HTMLElement): (string | undefined)[] {
        return Array.from(root.querySelectorAll('.ui-message-stack__title'), title =>
            title.textContent?.trim()
        );
    }

    afterEach(() => {
        localStorage.removeItem('uiMessagesDismissed');
        const toast = TestBed.inject(UiToastService);
        toast.toasts().forEach(item => toast.dismiss(item.id));
        return page.viewport(1280, 800);
    });

    describe('with an offline agent', () => {
        const since = format(OFFLINE_SINCE, 'HH:mm');

        it.each([1280, 390])(
            'tells above the filter which gateway is down at %i px',
            async width => {
                const root = await render(of([IDLE, OFFLINE]), width);

                expect(messages(root)).toEqual([
                    `Gateway of Builder is unreachable since ${since}`
                ]);
                const stack = root.querySelector('.ui-message-stack')!;
                expect(stack.textContent).toContain('New runs will fail.');
                expect(stack.querySelector('tabler-icon svg')).not.toBeNull();
                expect(stack.getBoundingClientRect().top).toBeGreaterThan(
                    root.querySelector('.page-header')!.getBoundingClientRect().bottom
                );
                expect(stack.getBoundingClientRect().bottom).toBeLessThanOrEqual(
                    root.querySelector('.agents__filter')!.getBoundingClientRect().top
                );
                expect(overflowing(root.querySelector('ui-message-stack')!)).toEqual([]);
                expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
                expect(names(root)).toEqual(['Builder', 'Tester']);
                expect(row(root, 'Builder').cells[1].textContent?.trim()).toBe('Offline');
                expect(titles(row(root, 'Builder'))).toEqual(['#21 Broken']);
            }
        );

        it('keeps the message whatever the filter is and takes it away with the outage', async () => {
            const root = await render(of([IDLE, OFFLINE]));

            filterBy(root, 'Idle');
            expect(messages(root)).toHaveLength(1);
            filterBy(root, 'Offline');
            expect(names(root)).toEqual(['Builder']);

            receive(agent(3));
            expect(messages(root)).toEqual([]);
        });

        it('hides a dismissed message until the next outage', async () => {
            const root = await render(of([OFFLINE]));

            click(root.querySelector<HTMLElement>('.ui-message-stack__dismiss'));
            expect(messages(root)).toEqual([]);
            receive({ ...OFFLINE, queueCount: 1 });
            expect(messages(root)).toEqual([]);

            receive(agent(3));
            const next = new Date(OFFLINE_SINCE.getTime() + 1000).toISOString();
            receive({ ...OFFLINE, offlineSince: next });
            expect(messages(root)).toHaveLength(1);
        });

        it('shows the name of the agent as plain text', async () => {
            const name = '<img src=x onerror=alert(1)>';
            const root = await render(of([OFFLINE]), 1280, undefined, [{ ...USERS[2], name }]);

            expect(messages(root)[0]).toContain(name);
            expect(root.querySelector('.ui-message-stack img')).toBeNull();
        });

        it('waits for translations that arrive after the agents', async () => {
            const translations$ = new Subject<TranslationObject>();
            const root = await render(of([OFFLINE]), 1280, translations$);
            expect(messages(root)).toEqual([]);

            translations$.next(en);
            translations$.complete();
            fixture.detectChanges();
            expect(messages(root)).toEqual([`Gateway of Builder is unreachable since ${since}`]);
        });

        it('keeps the page and the message when the translations fail to load', async () => {
            const translations$ = new Subject<TranslationObject>();
            const root = await render(of([OFFLINE]), 1280, translations$);

            // Every translate pipe reports the failed load as an unhandled error.
            const onUnhandledError = vi.fn();
            rxConfig.onUnhandledError = onUnhandledError;
            translations$.error(new Error('down'));
            fixture.detectChanges();
            await expect.poll(() => onUnhandledError.mock.calls.length).toBeGreaterThan(0);
            rxConfig.onUnhandledError = null;

            expect(names(root)).toEqual(['Builder']);
            expect(messages(root)).toEqual(['AGENT_OPS.OFFLINE.TITLE']);
        });
    });

    it('shows the name, state and work of every agent', async () => {
        const root = await render(of([IDLE, WORKING]));

        const headers = Array.from(root.querySelectorAll('th'), th => th.textContent?.trim());
        expect(headers).toEqual(['Agent', 'State', 'Current work', 'Queued']);
        expect(tableRows(root)).toHaveLength(2);
        const working = row(root, 'Builder');
        expect(working.cells[1].textContent?.trim()).toBe('Working');
        expect(titles(working)).toEqual(['#60 Build it']);
        expect(working.querySelector('a')?.getAttribute('href')).toBe('/project/1/issue/60');
        expect(reasons(working)).toEqual(['Working']);
        const idle = row(root, 'Tester');
        expect(idle.cells[1].textContent?.trim()).toBe('Idle');
        expect(idle.cells[2].textContent?.trim()).toBe('—');
    });

    it('sums up the agents, the running ones and the queue', async () => {
        const root = await render(of([FAILED, MERGING, WORKING, BUSY, QUEUED]));

        expect(summary(root)?.textContent?.trim()).toBe('5 agents · 4 running · 2 queued');
        filterBy(root, 'Queued');
        expect(summary(root)?.textContent?.trim()).toBe('5 agents · 4 running · 2 queued');
    });

    it('counts a single agent in the singular', async () => {
        const root = await render(of([IDLE]));

        expect(summary(root)?.textContent?.trim()).toBe('1 agent · 0 running · 0 queued');
    });

    it('filters the agents by state', async () => {
        const root = await render(of([FAILED, MERGING, WORKING, BUSY, QUEUED]));

        expect(filterButtons(root).map(button => button.innerText.split(/\s+/).join(' '))).toEqual([
            'All 5',
            'Failed 1',
            'Needs you 0',
            'Working 3',
            'Queued 1',
            'Idle 0'
        ]);
        expect(filterButtons(root)[0].getAttribute('aria-pressed')).toBe('true');

        const working = filterBy(root, 'Working');
        expect(working.getAttribute('aria-pressed')).toBe('true');
        expect(names(root)).toEqual(['Builder', 'Planner', 'Scout']);

        click(working);
        expect(working.getAttribute('aria-pressed')).toBe('true');
        expect(names(root)).toEqual(['Builder', 'Planner', 'Scout']);

        filterBy(root, 'Needs you');
        expect(root.querySelector('table')).toBeNull();
        expect(root.textContent).toContain('No agents in this state.');
        expect(filterButtons(root)).toHaveLength(6);

        filterBy(root, 'All');
        expect(names(root)).toHaveLength(5);
    });

    it('shows how many runs are queued', async () => {
        const root = await render(of([QUEUED, WORKING]));

        expect(row(root, 'Tester').cells[1].textContent?.trim()).toBe('Queued');
        expect(row(root, 'Tester').cells[3].innerText.trim()).toBe('2');
        expect(row(root, 'Builder').cells[3].innerText.trim()).toBe('—');
    });

    it('shows the running task, then the failed ones and then the waiting ones', async () => {
        const root = await render(of([FAILED]));
        const coder = row(root, 'Coder');

        expect(coder.cells[1].textContent?.trim()).toBe('Failed');
        expect(titles(coder)).toEqual(['#40 Running', '#21 Broken', '#31 First']);
        expect(coder.querySelector('a')?.getAttribute('href')).toBe('/project/1/issue/40');
        expect(reasons(coder)).toEqual(['Working', 'Run failed', 'Waiting for approval']);
        expect(toggle(coder)?.textContent?.trim()).toBe('+2 more');

        click(toggle(coder));
        expect(titles(coder)).toEqual([
            '#40 Running',
            '#21 Broken',
            '#22 Broken too',
            '#31 First',
            '#32 Second'
        ]);
    });

    it.each([1280, 390])(
        'keeps an open pull request under the running task at %i px',
        async width => {
            const root = await render(of([MERGING]), width);
            const planner = row(root, 'Planner');

            expect(planner.cells[1].textContent?.trim()).toBe('Working');
            expect(titles(planner)).toEqual(['#71 Next task', '#70 Merge me']);
            expect(reasons(planner)).toEqual(['Working', 'Waiting for merge']);
            const merge = planner.querySelectorAll('.agent-work__status')[1];
            expect(isShown(merge)).toBe(true);
            expect(merge.querySelector('.agent-state--idle')).not.toBeNull();
        }
    );

    it.each([1280, 390])('tells what to do about every waiting task at %i px', async width => {
        const root = await render(of([THREE_WAITING]), width);
        const coder = row(root, 'Coder');
        click(toggle(coder));

        expect(reasons(coder)).toEqual(['Working', ...Array(3).fill('Waiting for approval')]);
        const hints = Array.from(coder.querySelectorAll('.agent-work__hint'));
        expect(hints.map(isShown)).toEqual([true, true, true]);
        expect(await tooltipOf(hints[0])).toContain('select “Send to Coder”');
    });

    it('ticks for the running task only', async () => {
        const start = Date.now();
        vi.useFakeTimers({ now: start });
        try {
            const root = await render(
                of([
                    agent(1, {
                        state: 'waiting',
                        isBusy: true,
                        waiting: [issue(31, 'First', { ...APPROVAL, elapsedMs: 60_000 })],
                        working: issue(40, 'Running', {
                            elapsedMs: 60_000,
                            runningSince: new Date(start).toISOString()
                        })
                    })
                ])
            );
            const times = () => {
                fixture.detectChanges();
                return Array.from(root.querySelectorAll('.agent-work__time'), time =>
                    time.textContent?.trim()
                );
            };

            expect(times()).toEqual(['1m 00s', '1m 00s']);
            vi.advanceTimersByTime(5000);
            expect(times()).toEqual(['1m 05s', '1m 00s']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('starts the filter and the table right under the navigation', async () => {
        const root = await render(of([IDLE]));

        const navigation = root.querySelector('app-agent-ops-nav')!.getBoundingClientRect();
        const filter = root.querySelector('.agents__filter')!.getBoundingClientRect();
        const table = root.querySelector('.agents__table')!.getBoundingClientRect();
        expect(filter.top - navigation.bottom).toBe(0);
        expect(table.top - filter.bottom).toBe(0);
    });

    it('frames the table in line with the message and the filter', async () => {
        const root = await render(of([IDLE, OFFLINE]));

        const frame = root.querySelector('.agents__table')!;
        const { left, right, bottom } = frame.getBoundingClientRect();
        const stack = root.querySelector('.ui-message-stack')!.getBoundingClientRect();
        const filter = root.querySelector('.agents__filter ui-choice')!.getBoundingClientRect();
        expect(getComputedStyle(frame).borderTopWidth).toBe('1px');
        expect([left, right]).toEqual([stack.left, stack.right]);
        expect(left).toBe(filter.left);
        expect(bottom - root.querySelector('table')!.getBoundingClientRect().bottom).toBe(1);
        const lastCell = tableRows(root).at(-1)!.querySelector('td')!;
        expect(getComputedStyle(lastCell).borderBottomWidth).toBe('0px');
    });

    it('scrolls many agents inside the frame', async () => {
        const many = Array.from({ length: 40 }, (_, i) => ({ ...IDLE, idUserAgent: 1000 + i }));
        const root = await render(of(many));
        root.style.cssText = 'display: block; height: 600px';

        const scroll = root.querySelector('.ui-table-scroll')!;
        expect(scroll.scrollHeight).toBeGreaterThan(scroll.clientHeight);
        expect(root.querySelector('.agents__table')!.getBoundingClientRect().bottom).toBeLessThan(
            root.getBoundingClientRect().bottom
        );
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
            of([agent(1, { state: 'waiting', waiting: [issue(31, 'First', APPROVAL)] })])
        );

        expect(row(root, 'Coder').cells[1].textContent?.trim()).toBe('Needs you');
        expect(titles(row(root, 'Coder'))).toEqual(['#31 First']);
        expect(toggle(root)).toBeNull();
    });

    it('expands and collapses the waiting tasks without another request', async () => {
        const root = await render(of([THREE_WAITING, TWO_WAITING_BUSY]));
        const coder = row(root, 'Coder');

        expect(titles(coder)).toEqual(['#40 Running', '#31 First']);
        expect(toggle(coder)?.textContent?.trim()).toBe('+2 more');
        expect(toggle(coder)?.getAttribute('aria-expanded')).toBe('false');

        click(toggle(coder));
        expect(titles(coder)).toEqual(['#40 Running', '#31 First', '#32 Second', '#33 Third']);
        expect(toggle(coder)?.textContent?.trim()).toBe('Show less');
        expect(toggle(coder)?.getAttribute('aria-expanded')).toBe('true');
        expect(titles(row(root, 'Planner'))).toEqual(['Private work', '#51 Plan A']);

        click(toggle(coder));
        expect(titles(coder)).toEqual(['#40 Running', '#31 First']);
        expect(load$).toHaveBeenCalledTimes(1);
    });

    it('changes a row by itself and keeps the expanded tasks and the filter', async () => {
        const root = await render(of([THREE_WAITING, TWO_WAITING_BUSY, IDLE]));
        filterBy(root, 'Needs you');
        click(toggle(row(root, 'Coder')));

        receive({ ...THREE_WAITING, working: null, isBusy: false });
        expect(titles(row(root, 'Coder'))).toEqual(['#31 First', '#32 Second', '#33 Third']);

        receive({ ...IDLE, state: 'waiting', waiting: [issue(80, 'New plan', APPROVAL)] });
        expect(names(root)).toEqual(['Coder', 'Planner', 'Tester']);
        expect(titles(row(root, 'Tester'))).toEqual(['#80 New plan']);

        receive({ ...THREE_WAITING, state: 'idle', isBusy: false, waiting: [], working: null });
        expect(names(root)).toEqual(['Planner', 'Tester']);
        expect(summary(root)?.textContent?.trim()).toBe('3 agents · 1 running · 0 queued');
        expect(load$).toHaveBeenCalledTimes(1);
    });

    it.each([1280, 390])('links the chat of the user at %i px', async width => {
        const chat = { idIssuePublic: null, issueTitle: null, stage: 'chat', idConversation: 12 };
        const root = await render(
            of([
                agent(3, {
                    state: 'working',
                    isBusy: true,
                    working: issue(0, '', { ...chat, conversationTitle: LONG_TITLE })
                }),
                agent(5, {
                    state: 'working',
                    isBusy: true,
                    working: issue(0, '', { ...chat, idProject: null, conversationTitle: '' })
                })
            ]),
            width
        );

        const named = row(root, 'Builder').querySelector('a');
        expect(named?.getAttribute('href')).toBe('/agent-chat/12');
        expect(named?.textContent?.trim()).toBe(LONG_TITLE);
        expect(titles(row(root, 'Tester'))).toEqual(['New conversation']);
        expect(row(root, 'Tester').querySelector('.agent-work__meta')?.textContent).toContain(
            'Chat'
        );
        expect(isShown(named)).toBe(true);
        expect(overflowingBoxes(root)).toEqual([]);
    });

    it.each([1280, 390])('says private where the work is hidden at %i px', async width => {
        const root = await render(of([TWO_WAITING_BUSY, BUSY]), width);

        expect(titles(row(root, 'Planner'))).toEqual(['Private work', '#51 Plan A']);
        expect(reasons(row(root, 'Planner'))).toEqual(['Working', 'Waiting for approval']);
        const busy = row(root, 'Scout');
        expect(busy.cells[1].textContent?.trim()).toBe('Working');
        expect(titles(busy)).toEqual(['Private work']);
        expect(reasons(busy)).toEqual(['Working']);
        expect(isShown(busy.cells[2])).toBe(true);
        expect(await tooltipOf(busy.cells[2].querySelector('button'))).toBe(
            en.AGENT.WORK.PRIVATE_HINT
        );
    });

    it.each([
        ['waiting_others', { isHiddenWaiting: true }, 'Needs others'],
        ['failed', { isHiddenFailed: true }, 'Failed']
    ])('tells the state of hidden work that is %s', async (state, hidden, label) => {
        const root = await render(of([agent(4, { state, ...hidden })]));
        const scout = row(root, 'Scout');

        expect(scout.cells[1].textContent?.trim()).toBe(label);
        expect(titles(scout)).toEqual(['Private work']);
        expect(reasons(scout)).toEqual([label]);
        expect(toggle(scout)).toBeNull();
    });

    it.each([1280, 390])('sets the tasks of an agent apart by space at %i px', async width => {
        const root = await render(of([THREE_WAITING]), width);
        const coder = row(root, 'Coder');
        click(toggle(coder));

        const works = Array.from(coder.querySelectorAll<HTMLElement>('app-agent-work'));
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        expect(works).toHaveLength(4);
        for (const [i, work] of works.entries()) {
            const title = work.querySelector('.agent-work__title')!.getBoundingClientRect();
            const meta = work.querySelector('.agent-work__meta')!.getBoundingClientRect();
            expect(getComputedStyle(work).borderTopWidth).toBe('0px');
            expect(meta.top - title.bottom).toBeLessThanOrEqual(2);
            if (i > 0) {
                const previous = works[i - 1].getBoundingClientRect();
                expect(title.top - previous.bottom).toBeCloseTo(rem, 0);
            }
        }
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
        expect(filterButtons(root)).toEqual([]);
        expect(summary(root)).toBeNull();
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
        expect(isShown(root.querySelector('.page-header h2'))).toBe(true);
        for (const reason of long.querySelectorAll<HTMLElement>(
            '.agent-work__status app-agent-state'
        )) {
            expect(reason.scrollWidth).toBeLessThanOrEqual(reason.clientWidth);
        }
    });

    describe('activity', () => {
        const button = (root: HTMLElement) =>
            root.querySelector<HTMLElement>('[data-testid="agents-activity"] button');
        const drawer = () => document.querySelector<HTMLElement>('.ui-drawer');

        function settle(): void {
            fixture.detectChanges();
            TestBed.tick();
        }

        it('opens beside the page, which stays usable, and loads again when reopened', async () => {
            loadPage$.mockClear();
            const root = await render(of([THREE_WAITING, IDLE]));
            expect(loadPage$).not.toHaveBeenCalled();

            expect(button(root)?.classList).toContain('ui-button--outlined');
            click(button(root));
            settle();
            expect(getComputedStyle(drawer()!).color).toBe(getComputedStyle(document.body).color);
            expect(drawer()?.textContent).toContain('Activity');
            expect(drawer()?.textContent).toContain('Started Design');
            expect(drawer()?.querySelector('a')?.getAttribute('href')).toBe('/project/1/issue/31');

            filterBy(root, 'Idle');
            expect(names(root)).toEqual(['Tester']);
            expect(drawer()).not.toBeNull();

            click(drawer()!.querySelector<HTMLElement>('.ui-drawer__close'));
            settle();
            expect(drawer()).toBeNull();

            click(button(root));
            settle();
            expect(loadPage$).toHaveBeenCalledTimes(2);
        });

        it.each([
            ['no agents', () => of([])],
            ['a failed list', () => throwError(() => new Error('down'))],
            ['a list that is loading', () => NEVER]
        ])('is available on a phone with %s', async (_, fleet$) => {
            const root = await render(fleet$(), 390);

            expect(isShown(button(root))).toBe(true);
            expect(smallTargets(root.querySelector('.page-header')!, 44, 'button')).toEqual([]);
            click(button(root));
            settle();
            expect(drawer()?.textContent).toContain('Started Design');
            expect(drawer()!.getBoundingClientRect().width).toBe(390);
            expect(overflowing(drawer()!)).toEqual([]);
        });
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
            for (const reason of root.querySelectorAll<HTMLElement>(
                '.agent-work__status app-agent-state'
            )) {
                expect(isShown(reason)).toBe(true);
                expect(reason.scrollWidth).toBeLessThanOrEqual(reason.clientWidth);
            }
        });

        it('filters through a select in line with the message', async () => {
            const root = await render(of([OFFLINE, IDLE, BUSY]), 390);
            const select = root.querySelector<HTMLElement>('.agents__filter [role="combobox"]')!;
            const shown = () => select.innerText.split(/\s+/).join(' ').trim();

            expect(filterButtons(root)).toEqual([]);
            expect(shown()).toBe('All 3');
            const box = select.getBoundingClientRect();
            const stack = root.querySelector('.ui-message-stack')!.getBoundingClientRect();
            expect([box.left, box.right]).toEqual([stack.left, stack.right]);
            expect(box.height).toBeGreaterThanOrEqual(44);
            expect(summary(root)!.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.top);

            click(select);
            const options = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));
            expect(options.map(option => option.innerText.split(/\s+/).join(' ').trim())).toEqual([
                'All 3',
                'Offline 1',
                'Failed 0',
                'Needs you 0',
                'Working 1',
                'Queued 0',
                'Idle 1'
            ]);
            click(options[1]);
            expect(shown()).toBe('Offline 1');
            expect(names(root)).toEqual(['Builder']);
        });

        it('leaves the list without a frame over the whole width', async () => {
            const root = await render(of([IDLE]), 390);
            const frame = root.querySelector('.agents__table')!;

            expect(getComputedStyle(frame).borderTopWidth).toBe('0px');
            expect(frame.getBoundingClientRect().width).toBe(root.getBoundingClientRect().width);
        });

        it('names the queue and leaves out an empty one', async () => {
            const root = await render(of([QUEUED, IDLE_SCOUT]), 390);

            expect(textLines(row(root, 'Tester'))).toEqual(['TE', 'Tester', 'Queued', '2 queued']);
            expect(textLines(row(root, 'Scout'))).toEqual(['SC', 'Scout', 'Idle']);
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
            expect(isShown(root.querySelector('.page-header h2'))).toBe(false);
            expect(isShown(root.querySelector('thead'))).toBe(false);
        });

        it('leaves out the work of an agent that has none to show', async () => {
            const root = await render(of([IDLE]), 390);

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
            expect(root.querySelectorAll('td[role="cell"]')).toHaveLength(4);
            expect(root.querySelectorAll('th[role="columnheader"]')).toHaveLength(4);
        });
    });
});
