import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterLink, provideRouter } from '@angular/router';
import { TranslateLoader, TranslateModule } from '@ngx-translate/core';
import { Observable, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { IssueViewMode } from 'src/app/issue/constants/issue-view-modes.enum';
import { IssueLastViewStorage } from 'src/app/issue/util/issue-last-view.storage';
import { NotificationStore } from 'src/app/notification/store/notification.store';
import { TablerIconStub } from 'src/testing/stubs';
import { MobileLocation } from '../../entity/mobile-location';
import { ProjectContextStore } from '../../store/project-context.store';
import { UnreadBadgeStore } from '../../store/unread-badge.store';
import { MobileBottomBarComponent } from './mobile-bottom-bar.component';
// The bottom bar height is a global token.
import 'src/styles.scss';

@Component({ selector: 'app-page-stub', template: '', standalone: true })
class PageStub {}

class LabelLoader implements TranslateLoader {
    public getTranslation(): Observable<Record<string, Record<string, string>>> {
        return of({
            HOME: {
                TASKS: 'Tasks',
                WIKI: 'Wiki',
                MESSAGES: 'Messages',
                MORE: 'More',
                UNREAD_NOTIFICATIONS: 'unread notifications: {{count}}',
                BOTTOM_BAR: 'Main navigation'
            },
            AGENT_CHAT: { MENU_LABEL: 'Agent chat' }
        });
    }
}

describe('MobileBottomBarComponent', () => {
    let fixture: ComponentFixture<MobileBottomBarComponent>;
    const onMore = vi.fn();

    beforeEach(() => page.viewport(390, 844));

    afterEach(async () => {
        localStorage.clear();
        onMore.mockClear();
        await page.viewport(1280, 800);
    });

    async function render(
        url: string,
        {
            idProject = 4,
            messages = '',
            agentChat = '',
            notifications = 0
        }: {
            idProject?: number | null;
            messages?: string;
            agentChat?: string;
            notifications?: number;
        } = {}
    ): Promise<HTMLElement> {
        await TestBed.configureTestingModule({
            declarations: [MobileBottomBarComponent],
            imports: [
                TranslateModule.forRoot({
                    loader: { provide: TranslateLoader, useClass: LabelLoader },
                    fallbackLang: 'en'
                }),
                RouterLink,
                TablerIconStub
            ],
            providers: [
                provideRouter([{ path: '**', component: PageStub }]),
                { provide: ProjectContextStore, useValue: { idProject: signal(idProject) } },
                {
                    provide: UnreadBadgeStore,
                    useValue: { messages: signal(messages), agentChat: signal(agentChat) }
                },
                {
                    provide: NotificationStore,
                    useValue: { unreadCount: signal(notifications) }
                }
            ]
        }).compileComponents();
        fixture = TestBed.createComponent(MobileBottomBarComponent);
        fixture.componentRef.setInput('location', MobileLocation.of(url));
        fixture.componentInstance.more.subscribe(onMore);
        fixture.autoDetectChanges();
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    const tabs = (element: HTMLElement): HTMLElement[] => [
        ...element.querySelectorAll<HTMLElement>('nav a, nav button')
    ];
    const names = (element: HTMLElement): string[] =>
        tabs(element).map(tab => tab.textContent.replace(/\s+/g, ' ').trim());
    const tasksHref = (element: HTMLElement): string | null =>
        tabs(element)[0].getAttribute('href');

    it('shows five finger-sized tabs across the phone', async () => {
        const element = await render('/project/4/view');

        expect(names(element)).toEqual(['Tasks', 'Wiki', 'Messages', 'Agent chat', 'More']);
        expect(element.querySelector('nav')!.getAttribute('aria-label')).toBe('Main navigation');
        for (const tab of tabs(element)) {
            const box = tab.getBoundingClientRect();
            expect(box.width).toBeGreaterThanOrEqual(44);
            expect(box.height).toBeGreaterThanOrEqual(44);
            expect(box.left).toBeGreaterThanOrEqual(0);
            expect(box.right).toBeLessThanOrEqual(390);
        }
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
    });

    it('shows Agent chat with the icon it has in the menu', async () => {
        const element = await render('/project/4/view');

        const icon = element.querySelector('[data-testid="tab-agent-chat"] tabler-icon');
        expect(icon?.getAttribute('icon')).toBe('message-chatbot');
    });

    it('fits a 320 px phone', async () => {
        await page.viewport(320, 640);
        const element = await render('/project/4/view', { messages: '99+', agentChat: '99+' });

        for (const tab of tabs(element)) {
            expect(tab.scrollWidth).toBeLessThanOrEqual(tab.clientWidth);
            expect(tab.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
        }
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
    });

    it.each([
        ['/project/4/issue/view/table', 'Tasks'],
        ['/project/4/wiki/project/intro', 'Wiki'],
        ['/message/list', 'Messages'],
        ['/agent-chat', 'Agent chat'],
        ['/project/4/release', 'More']
    ])('marks one tab as current on %s: %s', async (url, name) => {
        const element = await render(url);
        const current = element.querySelectorAll('[aria-current="page"]');

        expect(current.length).toBe(1);
        expect(current[0].textContent).toContain(name);
    });

    it('links the tabs to the project in context', async () => {
        const element = await render('/message/list');

        expect(tabs(element).map(tab => tab.getAttribute('href'))).toEqual([
            '/project/4/issue/view/table',
            '/project/4/wiki',
            '/message',
            '/agent-chat',
            null
        ]);
    });

    it('leads Tasks to the view used last in the project', async () => {
        IssueLastViewStorage.save(4, IssueViewMode.CALENDAR);
        IssueLastViewStorage.save(5, IssueViewMode.GANTT);

        expect(tasksHref(await render('/project/4/view'))).toBe('/project/4/issue/view/calendar');
    });

    it('follows the view while the user moves on', async () => {
        const element = await render('/project/4/issue/view/kanban');
        // The board is open but has not been remembered yet.
        expect(tasksHref(element)).toBe('/project/4/issue/view/kanban');

        IssueLastViewStorage.save(4, IssueViewMode.KANBAN);
        fixture.componentRef.setInput('location', MobileLocation.of('/project/4/wiki'));
        await fixture.whenStable();

        expect(tasksHref(element)).toBe('/project/4/issue/view/kanban');
    });

    it('says the unread counts with the names of the tabs', async () => {
        await render('/project/4/view', { messages: '12', agentChat: '1' });

        for (const name of ['Tasks', 'Wiki', 'Messages 12', 'Agent chat 1']) {
            await expect.element(page.getByRole('link', { name, exact: true })).toBeVisible();
        }
    });

    it('has no Tasks and Wiki without a project', async () => {
        const element = await render('/', { idProject: null });

        expect(names(element)).toEqual(['Messages', 'Agent chat', 'More']);
    });

    it('asks for the menu on More', async () => {
        const element = await render('/project/4/view');

        await userEvent.click(tabs(element)[4]);

        expect(onMore).toHaveBeenCalledTimes(1);
        expect(tabs(element)[4].getAttribute('aria-haspopup')).toBe('dialog');
    });

    it('says whether the menu is open', async () => {
        const element = await render('/project/4/view');
        expect(tabs(element)[4].getAttribute('aria-expanded')).toBe('false');

        fixture.componentRef.setInput('isMenuOpen', true);
        await fixture.whenStable();

        expect(tabs(element)[4].getAttribute('aria-expanded')).toBe('true');
    });

    it('marks More with a dot while there are unread notifications', async () => {
        const read = await render('/project/4/view');
        expect(read.querySelector('[data-testid="tab-more-dot"]')).toBeNull();
        TestBed.resetTestingModule();

        const element = await render('/project/4/view', { notifications: 3 });
        const dot = element.querySelector('[data-testid="tab-more-dot"]')!.getBoundingClientRect();
        const tab = tabs(element)[4].getBoundingClientRect();

        expect([dot.width, dot.height]).toEqual([9, 9]);
        expect(dot.right).toBeLessThanOrEqual(tab.right);
        expect(dot.top).toBeGreaterThanOrEqual(tab.top);
        await expect
            .element(
                page.getByRole('button', { name: 'More unread notifications: 3', exact: true })
            )
            .toBeVisible();
    });
});
