import { NgTemplateOutlet } from '@angular/common';
import { Component, input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, RouterLink, RouterLinkActive, RouterOutlet, provideRouter } from '@angular/router';
import { TranslateLoader, TranslateModule, TranslationObject } from '@ngx-translate/core';
import { Observable, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { AgentConversationUnreadStore } from 'src/app/agent-chat/store/agent-conversation-unread.store';
import { AgentFleetStore } from 'src/app/agent-ops/store/agent-fleet.store';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { CommandPaletteService } from 'src/app/core/command/command-palette.service';
import { HotkeyService, RailToggleHandler } from 'src/app/core/command/hotkey.service';
import { MessageUnreadStore } from 'src/app/message/store/message-unread.store';
import { NotificationCenterComponent } from 'src/app/notification/components/notification-center/notification-center.component';
import { NotificationMenuComponent } from 'src/app/notification/components/notification-menu/notification-menu.component';
import { NotificationApi } from 'src/app/notification/api/notification.api.service';
import { NotificationStore } from 'src/app/notification/store/notification.store';
import { TrackerControlVariant } from 'src/app/shared/tracker/constants/tracker-control-variant.enum';
import { UiMenuComponent } from 'src/app/ui/components/menu/menu.component';
import { UiPopoverComponent } from 'src/app/ui/components/popover/popover.component';
import { UiSheetGrabComponent } from 'src/app/ui/components/sheet-grab/sheet-grab.component';
import { UiTooltipComponent } from 'src/app/ui/components/tooltip/tooltip.component';
import { UiTooltipDirective } from 'src/app/ui/directives/tooltip.directive';
import { applyReducedMotionStyles } from 'src/testing/media';
import { dragSheet, releaseSheet, settledSheet } from 'src/testing/sheet';
import { AvatarStub, TablerIconStub } from 'src/testing/stubs';
import { applyTouchQueries } from 'src/testing/touch';
import { MobileBottomBarComponent } from '../../components/mobile-bottom-bar/mobile-bottom-bar.component';
import { SideMenuComponent } from '../../components/side-menu/side-menu.component';
import { UserMenuComponent } from '../../components/user-menu/user-menu.component';
import { ProjectSwitcherVariant } from '../../constants/project-switcher-variant.enum';
import { ProjectContextStore } from '../../store/project-context.store';
import { ShellLayoutComponent } from './shell-layout.component';
// The shell lays out with Tailwind utilities; sheets are styled globally.
import 'src/styles.scss';
import 'src/tailwind.css';

@Component({
    selector: 'app-page-stub',
    template: '<button>In the page</button>',
    standalone: true
})
class PageStub {}

@Component({ selector: 'app-license-banner', template: '', standalone: false })
class LicenseBannerStub {}

@Component({ selector: 'app-mobile-top-bar', template: '', standalone: false })
class MobileTopBarStub {
    public readonly titleKey = input('');
}

@Component({
    selector: 'app-project-switcher',
    template: '<button style="height: 44px">Project</button>',
    standalone: false
})
class ProjectSwitcherStub {
    public readonly variant = input<ProjectSwitcherVariant>();
}

@Component({ selector: 'app-tracker-control', template: '', standalone: false })
class TrackerControlStub {
    public readonly variant = input<TrackerControlVariant>();
}

class LabelLoader implements TranslateLoader {
    public getTranslation(): Observable<TranslationObject> {
        return of({ HOME: { MORE: 'More' } });
    }
}

describe('The menu under More', () => {
    let fixture: ComponentFixture<ShellLayoutComponent>;
    let railToggle: RailToggleHandler | null = null;
    const openPalette = vi.fn();

    beforeEach(() => page.viewport(390, 844));

    afterEach(async () => {
        openPalette.mockClear();
        localStorage.clear();
        await page.viewport(1280, 800);
    });

    async function render(): Promise<void> {
        await TestBed.configureTestingModule({
            declarations: [
                ShellLayoutComponent,
                LicenseBannerStub,
                MobileTopBarStub,
                MobileBottomBarComponent,
                SideMenuComponent,
                UserMenuComponent,
                NotificationMenuComponent,
                NotificationCenterComponent,
                ProjectSwitcherStub,
                TrackerControlStub,
                UiMenuComponent,
                UiPopoverComponent,
                UiSheetGrabComponent,
                UiTooltipDirective,
                UiTooltipComponent
            ],
            imports: [
                RouterOutlet,
                RouterLink,
                RouterLinkActive,
                NgTemplateOutlet,
                TranslateModule.forRoot({
                    loader: { provide: TranslateLoader, useClass: LabelLoader },
                    fallbackLang: 'en'
                }),
                TablerIconStub,
                AvatarStub
            ],
            providers: [
                provideRouter([{ path: '**', component: PageStub }]),
                {
                    provide: ProjectContextStore,
                    useValue: {
                        load: () => undefined,
                        idProject: signal(1),
                        canUpdateProject: signal(true)
                    }
                },
                { provide: CommandPaletteService, useValue: { open: openPalette } },
                {
                    provide: MessageUnreadStore,
                    useValue: { unread$: of(new Map()), load: () => undefined }
                },
                {
                    provide: AgentConversationUnreadStore,
                    useValue: { count: signal(0), load: () => undefined }
                },
                {
                    provide: AgentFleetStore,
                    useValue: {
                        working: signal(4),
                        failed: signal(1),
                        waiting: signal(2),
                        offline: signal(0),
                        reset: () => undefined,
                        load: () => undefined
                    }
                },
                {
                    provide: NotificationStore,
                    useValue: {
                        unreadCount: signal(0),
                        mentionUnreadCount: signal(0),
                        groupedByProject: signal([]),
                        all: signal([])
                    }
                },
                { provide: NotificationApi, useValue: {} },
                {
                    provide: AuthStore,
                    useValue: {
                        user: signal({
                            idUser: 1,
                            name: 'Rita',
                            email: 'r@r.sk',
                            colorAvatarBg: '#111'
                        })
                    }
                },
                {
                    provide: HotkeyService,
                    useValue: {
                        registerRailToggle: (handler: RailToggleHandler | null) =>
                            (railToggle = handler)
                    }
                }
            ]
        })
            .overrideComponent(NotificationCenterComponent, {
                set: {
                    template:
                        '<button data-testid="close-notifications" (click)="closed.emit()">x</button>'
                }
            })
            .compileComponents();
        fixture = TestBed.createComponent(ShellLayoutComponent);
        fixture.autoDetectChanges();
        await TestBed.inject(Router).navigateByUrl('/project/1/view');
        await fixture.whenStable();
    }

    const get = (testId: string): HTMLElement =>
        document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
    const menu = (): HTMLElement => get('project-left-menu');
    const more = (): HTMLElement => get('tab-more');
    const isShown = (): boolean => menu().checkVisibility({ visibilityProperty: true });
    const backdrop = (): HTMLElement | null =>
        document.querySelector<HTMLElement>('[data-testid="side-menu-backdrop"]');

    async function openMenu(): Promise<void> {
        await render();
        await userEvent.click(more());
        await vi.waitFor(() => expect(menu().contains(document.activeElement)).toBe(true));
        await settledSheet();
    }

    async function expectClosedWithFocusOnMore(): Promise<void> {
        await vi.waitFor(() => expect(isShown()).toBe(false));
        expect(backdrop()).toBeNull();
        // The focus trap would pull the focus back a moment later.
        await new Promise(resolve => setTimeout(resolve, 50));
        expect(document.activeElement).toBe(more());
        expect(more().getAttribute('aria-expanded')).toBe('false');
    }

    it('is neither visible nor focusable until it is asked for', async () => {
        await render();

        expect(isShown()).toBe(false);
        expect(backdrop()).toBeNull();
        get('sidebar-messages').focus();
        expect(menu().contains(document.activeElement)).toBe(false);
        expect(more().getAttribute('aria-expanded')).toBe('false');
        expect(menu().getAttribute('role')).toBeNull();
    });

    it('opens as a dialog at the bottom of the screen', async () => {
        await openMenu();

        const box = menu().getBoundingClientRect();
        expect([box.left, box.right, box.bottom]).toEqual([0, 390, 844]);
        expect(box.height).toBeLessThanOrEqual(0.88 * 844);
        expect(menu().getAttribute('role')).toBe('dialog');
        expect(menu().getAttribute('aria-modal')).toBe('true');
        expect(menu().getAttribute('aria-label')).toBe('More');
        expect(more().getAttribute('aria-expanded')).toBe('true');
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
        expect(document.querySelector('[data-testid="side-menu-toggle"]')).toBeNull();
        // Nothing of the page or the bottom bar can be reached through it.
        for (const y of [10, 400, 820]) {
            const hit = document.elementFromPoint(20, y)!;
            expect(hit === backdrop() || menu().contains(hit), `y ${y}`).toBe(true);
        }
    });

    it('reaches the user at its very end, also on a small phone', async () => {
        await page.viewport(320, 568);
        await openMenu();

        // Fingers scroll what the styles let them; scrollIntoView moves hidden overflow too.
        const panel = menu().querySelector<HTMLElement>('.menu-panel')!;
        expect(panel.scrollHeight).toBeGreaterThan(panel.clientHeight);
        expect(getComputedStyle(panel).overflowY).toBe('auto');
        get('avatar-trigger').scrollIntoView();

        const box = get('avatar-trigger').getBoundingClientRect();
        expect(box.bottom).toBeLessThanOrEqual(568);
        expect(menu().getBoundingClientRect().top).toBeGreaterThan(0);
        expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320);
    });

    it('has finger-sized rows', async () => {
        await openMenu();
        const controls = [...menu().querySelectorAll<HTMLElement>('a, button')];

        expect(controls.length).toBeGreaterThan(10);
        for (const control of controls) {
            const box = control.getBoundingClientRect();
            expect(box.height, control.outerHTML).toBeGreaterThanOrEqual(44);
            expect(box.right).toBeLessThanOrEqual(390);
        }
    });

    it('counts the agents that failed or need a person', async () => {
        await openMenu();

        expect(get('sidebar-agents-alert').textContent?.trim()).toBe('3');
        expect(get('sidebar-agents-alert').getBoundingClientRect().right).toBeLessThanOrEqual(390);
    });

    it('keeps the focus inside', async () => {
        await openMenu();
        const count = menu().querySelectorAll('a, button').length;

        for (let i = 0; i < count + 2; i++) {
            await userEvent.tab();
            expect(menu().contains(document.activeElement), `tab ${i}`).toBe(true);
        }
        await userEvent.tab({ shift: true });
        expect(menu().contains(document.activeElement)).toBe(true);
    });

    it('closes on Escape', async () => {
        await openMenu();

        await userEvent.keyboard('{Escape}');

        await expectClosedWithFocusOnMore();
    });

    it('closes on a tap beside it', async () => {
        await openMenu();

        await userEvent.click(backdrop()!, { position: { x: 20, y: 20 } });

        await expectClosedWithFocusOnMore();
    });

    it('closes when dragged down', async () => {
        await openMenu();

        dragSheet(100);
        releaseSheet();

        await expectClosedWithFocusOnMore();
    });

    it.each([
        ['another page', 'sidebar-link-release'],
        ['the open page', 'sidebar-link-overview']
    ])('closes on a pick of %s', async (_, testId) => {
        await openMenu();

        await userEvent.click(get(testId));

        await vi.waitFor(() => expect(isShown()).toBe(false));
        expect(backdrop()).toBeNull();
    });

    it('opens the search and closes', async () => {
        await openMenu();

        await userEvent.click(get('side-menu-search'));

        expect(openPalette).toHaveBeenCalledTimes(1);
        await vi.waitFor(() => expect(isShown()).toBe(false));
    });

    it('stays open under the user menu and takes the focus back from it', async () => {
        await openMenu();
        await userEvent.click(get('avatar-trigger'));
        await vi.waitFor(() =>
            expect(document.activeElement?.getAttribute('role')).toBe('menuitem')
        );

        await userEvent.keyboard('{Escape}');

        await vi.waitFor(() => expect(document.querySelector('.ui-menu')).toBeNull());
        expect(isShown()).toBe(true);
        expect(document.activeElement).toBe(get('avatar-trigger'));

        await userEvent.keyboard('{Escape}');
        await expectClosedWithFocusOnMore();
    });

    it('gives way to the notifications, which return the focus to More', async () => {
        await openMenu();

        await userEvent.click(get('sidebar-notifications'));

        await vi.waitFor(() => expect(isShown()).toBe(false));
        await userEvent.click(get('close-notifications'));

        await vi.waitFor(() => expect(document.querySelector('.notif-overlay-panel')).toBeNull());
        await expectClosedWithFocusOnMore();
    });

    it('ignores the [ shortcut', async () => {
        await openMenu();

        railToggle?.toggle();
        await fixture.whenStable();

        expect(isShown()).toBe(true);
        expect(menu().classList).not.toContain('home-left-menu--collapsed');
        expect(localStorage.getItem('sideMenuCollapsed')).toBeNull();
    });

    it('does not move with reduced motion', async () => {
        await render();
        const restore = applyReducedMotionStyles();
        try {
            await userEvent.click(more());
            await vi.waitFor(() => expect(isShown()).toBe(true));

            expect(menu().getAnimations()).toEqual([]);
        } finally {
            restore();
        }
    });

    it('turns into the rail when a tablet is rotated', async () => {
        const restore = applyTouchQueries();
        try {
            await openMenu();

            await page.viewport(1024, 768);

            await vi.waitFor(() => expect(menu().classList).toContain('home-left-menu--collapsed'));
            expect(backdrop()).toBeNull();
            expect(menu().getAttribute('role')).toBeNull();
            expect(menu().getAttribute('aria-modal')).toBeNull();
            expect(menu().getBoundingClientRect().left).toBe(0);
            expect(menu().getBoundingClientRect().height).toBe(768);
            // The focus is free again.
            const inPage = document.querySelector<HTMLElement>('app-page-stub button')!;
            inPage.focus();
            await new Promise(resolve => setTimeout(resolve, 50));
            expect(document.activeElement).toBe(inPage);
        } finally {
            restore();
        }
    });
});
