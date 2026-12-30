import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { Observable, Subject, of, throwError } from 'rxjs';
import en from 'src/assets/i18n/en.json';
import { User } from 'src/app/auth/model/user.model';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { Project } from 'src/app/project/model/project.model';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeSubject } from 'src/app/shared/notice/constant/notice-subject.enum';
import { Notice } from 'src/app/shared/notice/model/notice.model';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { UserApi } from 'src/app/user/api/user.api.service';
import { overflowing } from 'src/testing/layout';
import { smallTargets } from 'src/testing/touch';
import { page } from 'vitest/browser';
import { AgentOpsModule } from '../../agent-ops.module';
import { AgentActivityApi } from '../../api/agent-activity.api.service';
import { AgentFleetApi } from '../../api/agent-fleet.api.service';
import { AgentActivityType } from '../../constants/agent-activity-type.enum';
import { AgentActivityItem, AgentActivityPage } from '../../model/agent-activity.model';
import { AgentRosterStore } from '../../store/agent-roster.store';
import { AgentActivityComponent } from './agent-activity.component';
import 'src/styles.scss';
import 'src/tailwind.css';

const USERS = [
    { idUser: 5, name: 'Coder', colorAvatarBg: '#112233', avatarInitials: 'CX' },
    { idUser: 6, name: 'Builder' }
] as User[];
const PROJECTS = [{ idProject: 1, name: 'RuRdesk' }] as Project[];
const LONG = 'Rewrite the notification workflow '.padEnd(120, 'W');

function event(idEvent: number, values: Partial<AgentActivityItem> = {}): AgentActivityItem {
    return {
        idEvent,
        createdAt: new Date().toISOString(),
        type: 'started',
        stage: 'design',
        idUserAgent: 5,
        idUser: null,
        idProject: 1,
        idIssuePublic: idEvent,
        issueTitle: `Task ${idEvent}`,
        idRelease: null,
        releaseName: null,
        ...values
    };
}

/** Events numbered from `newest` down. */
function events(newest: number, count: number): AgentActivityItem[] {
    return Array.from({ length: count }, (_, i) => event(newest - i));
}

function pageOf(items: AgentActivityItem[], nextCursor: string | null = null) {
    return of<AgentActivityPage>({ items, nextCursor });
}

const FLEET = [5, 6].map(idUserAgent => ({
    idUserAgent,
    state: 'idle',
    offlineSince: null,
    isBusy: false,
    queueCount: 0,
    waiting: [],
    failed: [],
    working: null,
    isHiddenWaiting: false,
    isHiddenFailed: false
}));

describe('AgentActivityComponent (browser)', () => {
    let fixture: ComponentFixture<AgentActivityComponent>;
    let agentActivity$: Subject<Notice<AgentActivityItem>>;
    let opened$: Subject<void>;
    let users: User[];
    let loadUsers: ReturnType<typeof vi.fn<() => Observable<User[]>>>;
    let loadPage$: ReturnType<
        typeof vi.fn<(id: number | null, cursor: string | null) => Observable<AgentActivityPage>>
    >;

    async function render(
        first: Observable<AgentActivityPage>,
        { width = 1280, isFleetDown = false } = {}
    ): Promise<HTMLElement> {
        await page.viewport(width, 800);
        users = USERS;
        loadUsers = vi.fn(() => of(users));
        loadPage$ = vi.fn(() => first);
        agentActivity$ = new Subject();
        opened$ = new Subject();
        await TestBed.configureTestingModule({
            imports: [AgentOpsModule, RouterModule.forRoot([]), TranslateModule.forRoot()],
            providers: [
                AgentRosterStore,
                { provide: AgentActivityApi, useValue: { loadPage$ } },
                {
                    provide: AgentFleetApi,
                    useValue: {
                        load$: () => (isFleetDown ? throwError(() => new Error()) : of(FLEET))
                    }
                },
                {
                    provide: NoticeService,
                    useValue: { agentFleet$: new Subject(), agentActivity$, opened$ }
                },
                { provide: UserApi, useValue: { load$: loadUsers } },
                { provide: ProjectContextStore, useValue: { projects: signal(PROJECTS) } }
            ]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        TestBed.inject(AgentRosterStore).load();
        fixture = TestBed.createComponent(AgentActivityComponent);
        const root: HTMLElement = fixture.nativeElement;
        root.style.width = `${Math.min(width, 540)}px`;
        root.style.height = '500px';
        fixture.detectChanges();
        return root;
    }

    function receive(item: AgentActivityItem): void {
        agentActivity$.next({
            subject: NoticeSubject.AgentActivity,
            action: NoticeAction.Create,
            payload: item
        });
        fixture.detectChanges();
    }

    function rows(root: HTMLElement): HTMLElement[] {
        return Array.from(root.querySelectorAll<HTMLElement>('[data-testid="activity-row"]'));
    }

    function links(root: HTMLElement): (string | undefined)[] {
        return Array.from(root.querySelectorAll('[data-testid="activity-row"] a'), link =>
            link.textContent?.trim().replace(/\s+/g, ' ')
        );
    }

    function click(root: ParentNode, testid: string): void {
        root.querySelector<HTMLElement>(`[data-testid="${testid}"] button`)!.click();
        fixture.detectChanges();
    }

    function pick(root: HTMLElement, label: string): string[] {
        root.querySelector<HTMLElement>('[role="combobox"]')!.click();
        fixture.detectChanges();
        const options = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));
        const name = (option: HTMLElement) =>
            option.querySelector('.activity__option-name')?.textContent?.trim() ?? '';
        const labels = options.map(name);
        options.find(option => name(option) === label)!.click();
        fixture.detectChanges();
        return labels;
    }

    afterEach(() => page.viewport(1280, 800));

    it.each([540, 390])('tells who did what, when and on which task at %i px', async width => {
        const root = await render(
            pageOf([
                event(9, { type: 'approved', idUser: 6, issueTitle: LONG }),
                event(8, {
                    idIssuePublic: null,
                    issueTitle: null,
                    idRelease: 7,
                    releaseName: 'v1.2'
                })
            ]),
            { width }
        );

        const [task, release] = rows(root);
        expect(task.textContent).toContain('Coder');
        expect(task.textContent).toContain('Design approved by Builder');
        expect(task.textContent).toContain('RuRdesk');
        expect(task.querySelector('time')?.textContent?.trim()).toMatch(/^\d\d:\d\d$/);
        expect(task.querySelector('a')?.getAttribute('href')).toBe('/project/1/issue/9');
        expect(task.querySelector('tabler-icon svg')).not.toBeNull();
        expect(release.querySelector('a')?.getAttribute('href')).toBe('/project/1/release/7');
        expect(links(root)).toEqual([`#9 ${LONG}`, 'v1.2']);
        expect(overflowing(root)).toEqual([]);
    });

    it('shows the avatar of the agent in the row and in the filter', async () => {
        const root = await render(pageOf([event(9, { type: 'approved', idUser: 6 })]));
        const shown = (element: Element) =>
            Array.from(element.querySelectorAll<HTMLElement>('.initials-avatar'), avatar => [
                avatar.textContent?.trim(),
                getComputedStyle(avatar).backgroundColor
            ]);

        expect(shown(rows(root)[0])).toEqual([['CX', 'rgb(17, 34, 51)']]);

        root.querySelector<HTMLElement>('[role="combobox"]')!.click();
        fixture.detectChanges();
        const options = Array.from(document.querySelectorAll('[role="option"]'));
        expect(options.map(option => shown(option).map(([initials]) => initials))).toEqual([
            [],
            ['BU'],
            ['CX']
        ]);
        (options[2] as HTMLElement).click();
        fixture.detectChanges();
        expect(shown(root.querySelector('[role="combobox"]')!)).toEqual([
            ['CX', 'rgb(17, 34, 51)']
        ]);
    });

    it('keeps the avatar above the icon and all texts on one left edge', async () => {
        const root = await render(pageOf([event(9)]));
        const box = (selector: string) =>
            rows(root)[0].querySelector(selector)!.getBoundingClientRect();
        const centre = (selector: string) => box(selector).left + box(selector).width / 2;
        const middle = (selector: string) => box(selector).top + box(selector).height / 2;

        expect(centre('.activity__icon')).toBeCloseTo(centre('.initials-avatar'), 0);
        expect(Math.abs(middle('.initials-avatar') - middle('.activity__agent'))).toBeLessThan(1);
        const left = box('.activity__agent').left;
        expect(box('.activity__what').left).toBeCloseTo(left, 0);
        expect(box('.activity__subject').left).toBeCloseTo(left, 0);
    });

    it('tells the events and the link apart by colour', async () => {
        const root = await render(
            pageOf([
                event(9, { type: 'failed' }),
                event(8, { type: 'waiting_approval' }),
                event(7, { type: 'pr_merged' }),
                event(6, { type: 'started' }),
                event(5, { type: 'queued' })
            ])
        );
        const colorOf = (element: Element) => getComputedStyle(element).color;

        const texts = rows(root).map(row => colorOf(row.querySelector('.activity__text')!));
        expect(new Set(texts).size).toBe(5);
        const link = colorOf(rows(root)[0].querySelector('a')!);
        expect(link).toBe(colorOf(document.body));
        expect(texts).not.toContain(link);
    });

    it('draws the icon of every event', async () => {
        const types = Object.values<string>(AgentActivityType);
        const root = await render(pageOf(types.map((type, i) => event(50 - i, { type }))));

        const icons = rows(root).map(row => row.querySelector('tabler-icon svg'));
        expect(icons).toHaveLength(types.length);
        expect(icons).not.toContain(null);
    });

    it('explains an empty list', async () => {
        const root = await render(pageOf([]));

        expect(root.textContent).toContain('No activity yet.');
        expect(rows(root)).toEqual([]);
    });

    it('offers another attempt after a failure', async () => {
        const root = await render(throwError(() => new Error('down')));
        expect(root.textContent).toContain('The activity could not be loaded.');

        loadPage$.mockReturnValue(pageOf([event(9)]));
        click(root, 'activity-retry');

        expect(links(root)).toEqual(['#9 Task 9']);
        expect(root.textContent).not.toContain('could not be loaded');
    });

    it('loads more and keeps the rows when that fails', async () => {
        const root = await render(pageOf([event(9)], 'c9'));

        loadPage$.mockReturnValue(throwError(() => new Error('down')));
        click(root, 'activity-more');
        expect(links(root)).toEqual(['#9 Task 9']);
        expect(root.textContent).toContain('More activity could not be loaded.');

        loadPage$.mockReturnValue(pageOf([event(8)]));
        click(root, 'activity-more');
        expect(links(root)).toEqual(['#9 Task 9', '#8 Task 8']);
        expect(root.querySelector('[data-testid="activity-more"]')).toBeNull();
    });

    it('says that events may be missing after a failed reconnect', async () => {
        const root = await render(pageOf([event(9)], 'c9'));

        loadPage$.mockReturnValue(throwError(() => new Error('down')));
        opened$.next();
        fixture.detectChanges();
        expect(root.textContent).toContain('Some new activity may be missing.');
        expect(links(root)).toEqual(['#9 Task 9']);

        loadPage$.mockReturnValue(pageOf([event(10), event(9)], 'c9'));
        click(root, 'activity-refresh');
        expect(links(root)).toEqual(['#10 Task 10', '#9 Task 9']);
        expect(root.textContent).not.toContain('Some new activity may be missing.');
    });

    it('filters by an agent of the roster', async () => {
        const root = await render(pageOf([event(9)]));

        loadPage$.mockReturnValue(pageOf([event(8, { idUserAgent: 6 })]));
        expect(pick(root, 'Builder')).toEqual(['All agents', 'Builder', 'Coder']);

        expect(loadPage$).toHaveBeenLastCalledWith(6, null);
        expect(links(root)).toEqual(['#8 Task 8']);
        pick(root, 'All agents');
        expect(loadPage$).toHaveBeenLastCalledWith(null, null);
    });

    it('offers only all agents without the roster', async () => {
        const root = await render(pageOf([event(9)]), { isFleetDown: true });

        expect(pick(root, 'All agents')).toEqual(['All agents']);
        expect(links(root)).toEqual(['#9 Task 9']);
    });

    it('loads the name of a person it does not know once', async () => {
        const root = await render(pageOf([event(9, { type: 'approved', idUser: 77 })]));
        expect(loadUsers).toHaveBeenCalledTimes(2);
        expect(root.textContent).toContain('Design approved by Unknown user');

        const anna: Partial<User> = { idUser: 78, name: 'Anna' };
        users = [...USERS, anna as User];
        receive(event(10, { type: 'cancelled', idUser: 78 }));
        expect(loadUsers).toHaveBeenCalledTimes(3);
        expect(root.textContent).toContain('Run cancelled by Anna');
    });

    it('shows a new event first and does not move the rows that are being read', async () => {
        const root = await render(pageOf(events(100, 60)));
        const list = root.querySelector<HTMLElement>('[data-testid="activity-list"]')!;
        // Anchoring by the browser would hide a mistake of the component.
        expect(getComputedStyle(list).overflowAnchor).toBe('none');

        receive(event(101));
        expect(list.scrollTop).toBe(0);
        expect(links(root)[0]).toBe('#101 Task 101');

        list.scrollTop = 900;
        await new Promise(requestAnimationFrame);
        const read = rows(root).find(
            row => row.getBoundingClientRect().top >= list.getBoundingClientRect().top
        )!;
        const top = read.getBoundingClientRect().top;
        receive(event(102));
        receive(event(103, { issueTitle: LONG }));

        expect(links(root)[0]).toContain('#103');
        expect(Math.abs(read.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
    });

    it('has targets for a finger on a phone', async () => {
        const root = await render(pageOf([event(9)], 'c9'), { width: 390 });

        expect(root.querySelector('[data-testid="activity-more"] button')).not.toBeNull();
        expect(smallTargets(root, 44, 'button, [role="combobox"]')).toEqual([]);
    });
});
