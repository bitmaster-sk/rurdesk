import { NgTemplateOutlet } from '@angular/common';
import { Component, input, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, RouterLink, RouterLinkActive, RouterOutlet, provideRouter } from '@angular/router';
import { TranslateLoader, TranslateModule } from '@ngx-translate/core';
import { Observable, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { AgentConversationUnreadStore } from 'src/app/agent-chat/store/agent-conversation-unread.store';
import { AgentFleetStore } from 'src/app/agent-ops/store/agent-fleet.store';
import { CommandPaletteService } from 'src/app/core/command/command-palette.service';
import { Message } from 'src/app/message/model/message.model';
import { MessageUnreadStore } from 'src/app/message/store/message-unread.store';
import { HotkeyService, RailToggleHandler } from 'src/app/core/command/hotkey.service';
import { TrackerControlVariant } from 'src/app/shared/tracker/constants/tracker-control-variant.enum';
import { UiSheetGrabComponent } from 'src/app/ui/components/sheet-grab/sheet-grab.component';
import { UiTooltipComponent } from 'src/app/ui/components/tooltip/tooltip.component';
import { UiTooltipDirective } from 'src/app/ui/directives/tooltip.directive';
import en from 'src/assets/i18n/en.json';
import { TablerIconStub } from 'src/testing/stubs';
import { applyTouchQueries, applyTouchStyles } from 'src/testing/touch';
import { ProjectSwitcherVariant } from '../../constants/project-switcher-variant.enum';
import { ProjectContextStore } from '../../store/project-context.store';
import { SideMenuComponent } from './side-menu.component';
// The spacing tokens the row and overlay geometry depend on live in the global styles.
import 'src/styles.scss';
import 'src/tailwind.css';

@Component({ selector: 'app-page-stub', template: '', standalone: true })
class PageStub {}

@Component({ selector: 'app-project-switcher', template: '', standalone: false })
class ProjectSwitcherStub {
    public readonly variant = input<ProjectSwitcherVariant>();
}

const openPalette = vi.fn();
const toggleNotifications = vi.fn();

@Component({ selector: 'app-notification-menu', template: '', standalone: false })
class NotificationMenuStub {
    public readonly badge = signal('');
    public readonly isOpen = signal(false);
    public readonly closed = output<void>();
    public toggle(origin: HTMLElement): void {
        toggleNotifications(origin);
    }
}

@Component({
    selector: 'app-tracker-control',
    template: '<div data-testid="tracker-control" style="height: 2rem"></div>',
    standalone: false
})
class TrackerControlStub {
    public readonly variant = input<TrackerControlVariant>(TrackerControlVariant.Bar);
}

@Component({
    selector: 'app-user-menu',
    template: '<button data-testid="avatar-trigger">Me</button>',
    standalone: false
})
class UserMenuStub {
    public readonly isRail = input(false);
}

// The global rows get their real labels so they are as wide as in the app.
class RowLabelLoader implements TranslateLoader {
    public getTranslation(): Observable<Record<string, Record<string, string>>> {
        return of({
            NOTIFICATION: { TITLE: 'Notifications' },
            HOME: { MESSAGES: 'Messages' },
            AGENT_OPS: {
                MENU_LABEL: 'Agents',
                RUNNING: 'Running',
                SUMMARY: en.AGENT_OPS.SUMMARY as unknown as string
            },
            AGENT: { STATE: en.AGENT.STATE as unknown as string },
            AGENT_CHAT: { MENU_LABEL: 'Agent chat' }
        });
    }
}

const COLLAPSED_KEY = 'sideMenuCollapsed';
const TABLET_COLLAPSED_KEY = 'sideMenuCollapsedTablet';

let railToggle: RailToggleHandler | null = null;

const fleet = {
    working: signal(0),
    failed: signal(0),
    waiting: signal(0),
    offline: signal(0),
    reset: vi.fn(),
    load: vi.fn()
};

function setFleet(working: number, failed: number, waiting: number, offline = 0): void {
    fleet.working.set(working);
    fleet.failed.set(failed);
    fleet.waiting.set(waiting);
    fleet.offline.set(offline);
}

async function render(
    url: string,
    {
        idProject = 1,
        isOwner = false,
        isCollapsed = false
    }: { idProject?: number | null; isOwner?: boolean; isCollapsed?: boolean } = {}
): Promise<HTMLElement> {
    // Saved by an earlier visit, as the store reads it on load.
    localStorage.setItem(COLLAPSED_KEY, isCollapsed ? '1' : '0');
    await TestBed.configureTestingModule({
        declarations: [
            SideMenuComponent,
            ProjectSwitcherStub,
            NotificationMenuStub,
            TrackerControlStub,
            UserMenuStub,
            UiSheetGrabComponent,
            UiTooltipDirective,
            UiTooltipComponent
        ],
        imports: [
            TranslateModule.forRoot({
                loader: { provide: TranslateLoader, useClass: RowLabelLoader },
                fallbackLang: 'en'
            }),
            RouterOutlet,
            RouterLink,
            RouterLinkActive,
            NgTemplateOutlet,
            TablerIconStub
        ],
        providers: [
            provideRouter([{ path: '**', component: PageStub }]),
            {
                provide: ProjectContextStore,
                useValue: { idProject: signal(idProject), canUpdateProject: signal(isOwner) }
            },
            { provide: CommandPaletteService, useValue: { open: openPalette } },
            {
                provide: MessageUnreadStore,
                useValue: {
                    unread$: of(
                        new Map([
                            ['1|null|2', new Array<Message>(10)],
                            ['4|null|3', new Array<Message>(2)]
                        ])
                    ),
                    load: () => undefined
                }
            },
            {
                provide: AgentConversationUnreadStore,
                useValue: { count: signal(1), load: () => undefined }
            },
            { provide: AgentFleetStore, useValue: fleet },
            {
                provide: HotkeyService,
                useValue: {
                    registerRailToggle: (handler: RailToggleHandler | null) =>
                        (railToggle = handler)
                }
            }
        ]
    }).compileComponents();
    await TestBed.inject(Router).navigateByUrl(url);
    const fixture = TestBed.createComponent(SideMenuComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
}

const menuOf = (element: HTMLElement): HTMLElement =>
    element.querySelector<HTMLElement>('[data-testid="project-left-menu"]')!;

/** As tall as the screen, as in the shell; component tests load no Tailwind utilities. */
function fillScreen(element: HTMLElement): void {
    Object.assign(element.style, { position: 'fixed', inset: '0 auto 0 0' });
    Object.assign(menuOf(element).style, { display: 'flex', flexDirection: 'column' });
}

const tooltip = (): string | undefined =>
    document.querySelector('.ui-tooltip')?.textContent?.trim();

const href = (element: HTMLElement, testId: string): string | null | undefined =>
    element.querySelector(`[data-testid="${testId}"]`)?.getAttribute('href');

describe('SideMenuComponent', () => {
    beforeEach(() => page.viewport(1280, 800));

    afterEach(async () => {
        setFleet(0, 0, 0);
        vi.clearAllMocks();
        localStorage.removeItem(COLLAPSED_KEY);
        localStorage.removeItem(TABLET_COLLAPSED_KEY);
        await page.viewport(1280, 800);
    });

    it('links to the context project on a page outside the project', async () => {
        const element = await render('/message/1/team/view', { idProject: 4 });

        expect(href(element, 'sidebar-link-overview')).toBe('/project/4/view');
        expect(href(element, 'sidebar-link-table')).toBe('/project/4/issue/view/table');
    });

    it('opens the command palette from the search button in the header', async () => {
        const element = await render('/table');

        element.querySelector<HTMLElement>('[data-testid="side-menu-search"]')?.click();

        expect(openPalette).toHaveBeenCalled();
    });

    // Regression: the shortcut hint grew the search button on hover and pushed the fold button
    // past the menu edge.
    it('keeps the fold button clear of the menu edge while the search names its shortcut', async () => {
        const tokens = document.createElement('style');
        tokens.textContent =
            ':root { --ui-space-s: 0.25rem; --ui-space: 0.5rem; --ui-space-m: 0.75rem; --ui-space-l: 1rem; }' +
            ' tabler-icon { display: inline-block; width: 16px; height: 16px; }';
        document.head.append(tokens);
        try {
            const element = await render('/table');
            const search = element.querySelector<HTMLElement>('[data-testid="side-menu-search"]')!;
            const toggle = element.querySelector<HTMLElement>('[data-testid="side-menu-toggle"]')!;
            const inside = (): number =>
                menuOf(element).getBoundingClientRect().left +
                menuOf(element).clientWidth -
                toggle.getBoundingClientRect().right;

            const before = toggle.getBoundingClientRect().left;
            expect(inside()).toBeGreaterThanOrEqual(8);

            await userEvent.hover(search);

            await vi.waitFor(() => expect(tooltip()).toBe('HOME.SEARCH (⌘K)'));
            expect(toggle.getBoundingClientRect().left).toBe(before);
            expect(inside()).toBeGreaterThanOrEqual(8);
            // The tip must not cover the fold button right next to the search.
            await vi.waitFor(() => {
                const tip = document.querySelector('.ui-tooltip')!.getBoundingClientRect();
                expect(tip.top).toBeGreaterThanOrEqual(toggle.getBoundingClientRect().bottom);
            });
            // A pointer left here would hover the next test's search button.
            await userEvent.unhover(search);
        } finally {
            tokens.remove();
        }
    });

    it('shows project settings only to the project owner', async () => {
        const member = await render('/table');
        expect(member.textContent).not.toContain('PROJECT.SETTINGS');
        TestBed.resetTestingModule();

        const owner = await render('/table', { isOwner: true });
        expect(owner.textContent).toContain('PROJECT.SETTINGS');
    });

    it('keeps only the global rows when the user has no project', async () => {
        const element = await render('/user', { idProject: null });

        expect(element.querySelector('[data-testid="project-switcher"]')).toBeNull();
        expect(element.querySelector('[data-testid="sidebar-link-overview"]')).toBeNull();
        expect(element.querySelector('[data-testid="sidebar-messages"]')).not.toBeNull();
    });

    it('keeps the timer above the global part and the user at the very bottom', async () => {
        const element = await render('/table');
        const box = (testId: string): DOMRect =>
            element.querySelector(`[data-testid="${testId}"]`)!.getBoundingClientRect();
        const menu = box('project-left-menu');

        expect(box('tracker-control').bottom).toBeLessThanOrEqual(box('sidebar-notifications').top);
        expect(box('agent-chat-menu').bottom).toBeLessThanOrEqual(box('avatar-trigger').top);
        expect(menu.bottom - box('avatar-trigger').bottom).toBeLessThan(24);
    });

    it('shows the unread counts from the stores and opens the notification center', async () => {
        const element = await render('/table');
        const messages = element.querySelector('[data-testid="sidebar-messages"]');
        expect(messages?.querySelector('.count')?.textContent?.trim()).toBe('12');
        expect(element.querySelector('[data-testid="agent-chat-badge"]')?.textContent?.trim()).toBe(
            '1'
        );
        expect(element.querySelector('[data-testid="sidebar-notifications"] .count')).toBeNull();

        element.querySelector<HTMLElement>('[data-testid="sidebar-notifications"]')?.click();

        expect(toggleNotifications).toHaveBeenCalled();
    });

    describe('agent counts', () => {
        const row = (element: HTMLElement): HTMLElement =>
            element.querySelector<HTMLElement>('[data-testid="sidebar-agents"]')!;
        const summary = (): string[] =>
            Array.from(
                document.querySelectorAll('[data-testid="sidebar-agents-summary"] > div'),
                line => line.textContent.trim().split(/\s+/).join(' ')
            );
        const alert = (element: HTMLElement): HTMLElement | null =>
            element.querySelector<HTMLElement>('[data-testid="sidebar-agents-alert"]');
        const text = (element: HTMLElement | null): string | undefined =>
            element?.textContent?.trim();

        it('forgets the agents of the previous user and loads them again', async () => {
            await render('/table');

            expect(fleet.reset).toHaveBeenCalledTimes(1);
            expect(fleet.load).toHaveBeenCalledTimes(1);
            expect(fleet.reset.mock.invocationCallOrder[0]).toBeLessThan(
                fleet.load.mock.invocationCallOrder[0]
            );
        });

        it('shows one number, of the agents that are offline, failed or need a person', async () => {
            setFleet(4, 1, 2, 3);
            const element = await render('/table');

            expect(text(row(element))).toBe('Agents 6');
            expect(text(alert(element))).toBe('6');

            setFleet(4, 0, 0, 1);
            await vi.waitFor(() => expect(text(alert(element))).toBe('1'));

            setFleet(5, 0, 0);
            await vi.waitFor(() => expect(alert(element)).toBeNull());
        });

        it('shows nothing for no agents and shortens large numbers', async () => {
            const element = await render('/table');
            expect(alert(element)).toBeNull();
            expect(row(element).getAttribute('aria-label')).toBeNull();

            setFleet(100, 60, 60);
            await vi.waitFor(() => expect(text(alert(element))).toBe('99+'));
        });

        it('is red only when an agent failed or is offline', async () => {
            setFleet(0, 1, 2);
            const element = await render('/table');
            const messages = element.querySelector('[data-testid="sidebar-messages"] .count')!;
            const red = getComputedStyle(messages).backgroundColor;
            expect(getComputedStyle(alert(element)!).backgroundColor).toBe(red);

            setFleet(0, 0, 3);
            await vi.waitFor(() =>
                expect(getComputedStyle(alert(element)!).backgroundColor).not.toBe(red)
            );

            setFleet(0, 0, 3, 1);
            await vi.waitFor(() =>
                expect(getComputedStyle(alert(element)!).backgroundColor).toBe(red)
            );
        });

        it.each([
            [4, 1, 2, 3, '3 offline · 4 running · 1 failed · 2 need you'],
            [1, 0, 1, 0, '1 running · 1 needs you'],
            [0, 2, 0, 0, '2 failed'],
            [0, 0, 0, 1, '1 offline']
        ])(
            'explains %i, %i, %i and %i in words',
            async (working, failed, waiting, offline, words) => {
                setFleet(working, failed, waiting, offline);
                const element = await render('/table');

                expect(row(element).getAttribute('aria-label')).toBe(`Agents: ${words}`);
                row(element).focus();
                await vi.waitFor(() =>
                    expect(summary()).toEqual([
                        `${offline} Offline`,
                        `${failed} Failed`,
                        `${waiting} Needs you`,
                        `${working} Running`
                    ])
                );
            }
        );

        it('colours the states in the tooltip, mutes a zero and follows the changes', async () => {
            setFleet(4, 1, 0, 2);
            const element = await render('/table');
            row(element).focus();
            await vi.waitFor(() => expect(summary()).toHaveLength(4));

            const colours = Array.from(
                document.querySelectorAll('[data-testid="sidebar-agents-summary"] > div'),
                line => getComputedStyle(line.querySelector('b')!).color
            );
            expect(new Set(colours).size).toBe(4);
            const muted = getComputedStyle(
                document.querySelectorAll('[data-testid="sidebar-agents-summary"] > div')[2]
            );
            expect(Number(muted.opacity)).toBeLessThan(1);

            setFleet(5, 0, 3);
            await vi.waitFor(() =>
                expect(summary()).toEqual(['0 Offline', '0 Failed', '3 Needs you', '5 Running'])
            );
        });

        it('keeps only the alert in the rail, whole on the icon', async () => {
            setFleet(4, 60, 60);
            const element = await render('/table', { isCollapsed: true });

            const count = alert(element)!.getBoundingClientRect();
            expect(text(alert(element))).toBe('99+');
            expect(count.left).toBeGreaterThanOrEqual(menuOf(element).getBoundingClientRect().left);
            expect(count.right).toBeLessThanOrEqual(row(element).getBoundingClientRect().right);
            row(element).focus();
            await vi.waitFor(() =>
                expect(summary()).toEqual(['0 Offline', '60 Failed', '60 Needs you', '4 Running'])
            );
            expect(tooltip()).toMatch(/^Agents/);
        });

        it('fits the name and the count into the full menu', async () => {
            setFleet(100, 60, 60);
            const element = await render('/table');

            const name = row(element).querySelector('.text')!.getBoundingClientRect();
            const loud = alert(element)!.getBoundingClientRect();
            expect(name.right).toBeLessThanOrEqual(loud.left);
            expect(loud.right).toBeLessThanOrEqual(row(element).getBoundingClientRect().right);
            expect(row(element).scrollWidth).toBeLessThanOrEqual(row(element).clientWidth);
        });
    });

    it('marks Messages, Agents or Agent chat as the current page on their routes', async () => {
        const current = (element: HTMLElement): string[] =>
            ['sidebar-messages', 'sidebar-agents', 'agent-chat-menu'].filter(
                id =>
                    element.querySelector(`[data-testid="${id}"]`)?.getAttribute('aria-current') ===
                    'page'
            );

        expect(current(await render('/message/1/team/view'))).toEqual(['sidebar-messages']);
        TestBed.resetTestingModule();
        expect(current(await render('/agents'))).toEqual(['sidebar-agents']);
        TestBed.resetTestingModule();
        expect(current(await render('/agents/runs?view=finished'))).toEqual(['sidebar-agents']);
        TestBed.resetTestingModule();
        expect(current(await render('/agent-chat/5'))).toEqual(['agent-chat-menu']);
        TestBed.resetTestingModule();
        expect(current(await render('/table'))).toEqual([]);
    });

    it('links Messages, Agents and Agent chat to their pages', async () => {
        const element = await render('/table');

        expect(href(element, 'sidebar-messages')).toBe('/message');
        expect(href(element, 'sidebar-agents')).toBe('/agents');
        expect(href(element, 'agent-chat-menu')).toBe('/agent-chat');
        expect(element.querySelector('[aria-haspopup="menu"]')).toBeNull();
    });

    it('lists Agents between Messages and Agent chat, each with its own icon', async () => {
        const element = await render('/table');
        const rows = Array.from(element.querySelectorAll('.navigation.global .link'));

        expect(rows.map(row => row.getAttribute('data-testid'))).toEqual([
            'sidebar-notifications',
            'sidebar-messages',
            'sidebar-agents',
            'agent-chat-menu'
        ]);
        expect(rows.map(row => row.querySelector('tabler-icon')?.getAttribute('icon'))).toEqual([
            'bell',
            'message',
            'robot',
            'message-chatbot'
        ]);
    });

    it('shows the full menu until the user folds it, on the wiki too', async () => {
        const element = await render('/project/1/wiki');

        expect(menuOf(element).classList).not.toContain('home-left-menu--collapsed');
        expect(menuOf(element).getBoundingClientRect().width).toBeGreaterThan(150);
    });

    it('folds to an icon rail from the header button and opens again', async () => {
        const element = await render('/table');
        const toggle = element.querySelector<HTMLElement>('[data-testid="side-menu-toggle"]')!;

        toggle.click();

        await vi.waitFor(() =>
            expect(menuOf(element).classList).toContain('home-left-menu--collapsed')
        );
        expect(menuOf(element).getBoundingClientRect().width).toBeLessThan(60);
        expect(toggle.getAttribute('aria-label')).toBe('HOME.EXPAND_MENU');

        toggle.click();

        await vi.waitFor(() =>
            expect(menuOf(element).classList).not.toContain('home-left-menu--collapsed')
        );
        expect(toggle.getAttribute('aria-label')).toBe('HOME.COLLAPSE_MENU');
    });

    // Regression: the tip stayed where the fold button had been before the menu changed width.
    it('keeps the tip of the fold button on the button as the menu folds and opens', async () => {
        const element = await render('/table');
        const toggle = element.querySelector<HTMLElement>('[data-testid="side-menu-toggle"]')!;
        const tip = (): DOMRect => document.querySelector('.ui-tooltip')!.getBoundingClientRect();
        toggle.focus();
        // The overlay takes its place after the tip shows its text.
        await vi.waitFor(() => {
            expect(tooltip()).toBe('HOME.COLLAPSE_MENU ([)');
            expect(tip().top).toBeGreaterThanOrEqual(toggle.getBoundingClientRect().bottom);
        });

        toggle.click();

        await vi.waitFor(() => {
            expect(tooltip()).toBe('HOME.EXPAND_MENU ([)');
            expect(tip().left).toBeGreaterThanOrEqual(toggle.getBoundingClientRect().right);
        });

        toggle.click();

        await vi.waitFor(() => {
            expect(tooltip()).toBe('HOME.COLLAPSE_MENU ([)');
            expect(tip().top).toBeGreaterThanOrEqual(toggle.getBoundingClientRect().bottom);
        });
    });

    it('folds from the [ shortcut', async () => {
        const element = await render('/table');

        railToggle?.toggle();

        await vi.waitFor(() =>
            expect(menuOf(element).classList).toContain('home-left-menu--collapsed')
        );
    });

    it('opens in the rail when the user left it folded', async () => {
        const element = await render('/table', { isCollapsed: true });

        expect(menuOf(element).classList).toContain('home-left-menu--collapsed');
    });

    it('names every rail item and shows the name on focus', async () => {
        const element = await render('/table', { isCollapsed: true });
        const controls = [...menuOf(element).querySelectorAll<HTMLElement>('a, button')];

        for (const control of controls) {
            const name = control.getAttribute('aria-label') ?? control.textContent?.trim();
            expect(name, control.outerHTML).toBeTruthy();
        }
        for (const label of menuOf(element).querySelectorAll('.link .text')) {
            expect(label.getBoundingClientRect().width).toBeLessThanOrEqual(1);
        }

        element.querySelector<HTMLElement>('[data-testid="sidebar-messages"]')!.focus();
        await vi.waitFor(() => expect(tooltip()).toBe('Messages'));

        element.querySelector<HTMLElement>('[data-testid="side-menu-toggle"]')!.focus();
        await vi.waitFor(() => expect(tooltip()).toBe('HOME.EXPAND_MENU ([)'));
    });

    it('keeps the row tooltips out of the full menu', async () => {
        const element = await render('/table');

        element.querySelector<HTMLElement>('[data-testid="sidebar-messages"]')!.focus();
        await new Promise(resolve => setTimeout(resolve, 300));

        expect(tooltip()).toBeUndefined();
    });

    it('lines every rail icon up on one vertical axis', async () => {
        // The icon stub has no box of its own; give it the real icon's size.
        const size = document.createElement('style');
        size.textContent = 'tabler-icon { display: inline-block; width: 16px; height: 16px; }';
        document.head.append(size);
        try {
            const element = await render('/table', { isCollapsed: true, isOwner: true });
            // The axis of the rail's inside, without its right border.
            const axis =
                menuOf(element).getBoundingClientRect().left + menuOf(element).clientWidth / 2;
            const icons = [
                ...menuOf(element).querySelectorAll('.brand svg, .brand tabler-icon, .link .icon')
            ];

            expect(icons.length).toBeGreaterThan(10);
            for (const icon of icons) {
                const box = icon.getBoundingClientRect();
                expect(box.left + box.width / 2, icon.outerHTML).toBeCloseTo(axis, 0);
            }
        } finally {
            size.remove();
        }
    });

    // Headless Chromium hides scrollbars, so their width cannot be measured here: the styles that
    // keep them away are the observable part.
    it('scrolls the project links on a short screen without a scrollbar', async () => {
        const element = await render('/table', { isCollapsed: true });
        const navigation = getComputedStyle(menuOf(element).querySelector('.navigation')!);

        expect(navigation.overflowY).toBe('auto');
        expect(navigation.overflowX).toBe('hidden');
        expect(navigation.scrollbarWidth).toBe('none');
    });

    it('keeps the unread count whole on the icon in the rail', async () => {
        const element = await render('/table', { isCollapsed: true });
        const row = element.querySelector<HTMLElement>('[data-testid="sidebar-messages"]')!;
        const count = row.querySelector<HTMLElement>('.count')!.getBoundingClientRect();

        expect(count.right).toBeLessThanOrEqual(row.getBoundingClientRect().right);
        expect(count.right).toBeLessThanOrEqual(menuOf(element).getBoundingClientRect().right);
    });

    describe.each([
        [820, 1180],
        [1024, 768],
        [1024, 600],
        [1032, 1376],
        [1180, 820]
    ])('on a %i × %i tablet', (width, height) => {
        let restoreMouse: () => void;

        beforeEach(async () => {
            restoreMouse = applyTouchQueries();
            await page.viewport(width, height);
        });

        afterEach(() => restoreMouse());

        async function renderTablet(isCollapsed: boolean): Promise<HTMLElement> {
            setFleet(100, 60, 60);
            localStorage.setItem(TABLET_COLLAPSED_KEY, isCollapsed ? '1' : '0');
            const element = await render('/table', { isOwner: true });
            fillScreen(element);
            return element;
        }

        it('starts as a rail', async () => {
            const element = await render('/table');

            expect(menuOf(element).classList).toContain('home-left-menu--collapsed');
        });

        it.each([
            ['folded', true],
            ['unfolded', false]
        ])('keeps the timer, the global rows and the user in view while %s', async (_, folded) => {
            const element = await renderTablet(folded);

            for (const id of [
                'tracker-control',
                'sidebar-notifications',
                'sidebar-messages',
                'sidebar-agents',
                'agent-chat-menu',
                'avatar-trigger'
            ]) {
                const box = element.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
                expect(box.top, id).toBeGreaterThanOrEqual(0);
                expect(box.bottom, id).toBeLessThanOrEqual(height);
                expect(box.right, id).toBeLessThanOrEqual(width);
            }
            expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
        });

        it.each([
            ['folded', true],
            ['unfolded', false]
        ])('has finger-sized controls on a touch screen while %s', async (_, folded) => {
            const element = await renderTablet(folded);
            const restore = applyTouchStyles();
            try {
                const menu = menuOf(element).getBoundingClientRect();
                const controls = menuOf(element).querySelectorAll<HTMLElement>(
                    'a, .brand button, button.link'
                );

                expect(controls.length).toBeGreaterThan(10);
                for (const control of controls) {
                    const box = control.getBoundingClientRect();
                    expect(box.width, control.outerHTML).toBeGreaterThanOrEqual(44);
                    expect(box.height, control.outerHTML).toBeGreaterThanOrEqual(44);
                    expect(box.right, control.outerHTML).toBeLessThanOrEqual(menu.right);
                }
            } finally {
                restore();
            }
        });
    });

    it('keeps the full menu with compact rows in a tablet-sized window with a mouse', async () => {
        await page.viewport(1024, 768);
        const element = await render('/table');
        expect(menuOf(element).classList).not.toContain('home-left-menu--collapsed');
        const row = element.querySelector('[data-testid="sidebar-messages"]')!;

        expect(row.getBoundingClientRect().height).toBeLessThan(44);
    });

    // The shadow itself is paint; that the links overflow their box and carry it is observable.
    it.each([820, 1024, 1199])(
        'shades the edge of the project links where more of them scroll on a %i px tablet only',
        async width => {
            await page.viewport(width, 400);
            const element = await render('/table', { isOwner: true });
            fillScreen(element);
            const links = menuOf(element).querySelector<HTMLElement>('.navigation:not(.global)')!;
            expect(getComputedStyle(links).backgroundAttachment).not.toContain('local');

            const restore = applyTouchStyles();
            try {
                expect(links.scrollHeight).toBeGreaterThan(links.clientHeight);
                expect(getComputedStyle(links).backgroundAttachment).toContain('local');
            } finally {
                restore();
            }
        }
    );
});
