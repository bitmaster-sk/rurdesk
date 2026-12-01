import { Component, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { UiPopoverComponent } from 'src/app/ui/components/popover/popover.component';
import { UiSheetGrabComponent } from 'src/app/ui/components/sheet-grab/sheet-grab.component';
import { settledSheet } from 'src/testing/sheet';
import { applyTouchStyles } from 'src/testing/touch';
import { UiModule } from 'src/app/ui/ui.module';
import { TranslateModule } from '@ngx-translate/core';
import { provideRouter } from '@angular/router';
import { TablerIconStub } from 'src/testing/stubs';
import { NotificationApi } from '../../api/notification.api.service';
import { NotificationStore } from '../../store/notification.store';
import { NotificationCenterComponent } from '../notification-center/notification-center.component';
import { NotificationMenuComponent } from './notification-menu.component';
// The overlay geometry lives in the global styles.
import 'src/styles.scss';

@Component({ selector: 'app-notification-card', template: 'card', standalone: false })
class NotificationCardStub {
    public readonly notification = input<unknown>();
}

async function badge(unreadCount: number): Promise<string> {
    await TestBed.configureTestingModule({
        declarations: [NotificationMenuComponent],
        providers: [{ provide: NotificationStore, useValue: { unreadCount: signal(unreadCount) } }]
    })
        .overrideComponent(NotificationMenuComponent, { set: { template: '' } })
        .compileComponents();
    const fixture = TestBed.createComponent(NotificationMenuComponent);
    fixture.detectChanges();
    return fixture.componentInstance.badge();
}

/** The panel opened from the row of a side menu as wide as `menuWidth`. */
async function openPanel(menuWidth: string): Promise<DOMRect> {
    await TestBed.configureTestingModule({
        declarations: [
            NotificationMenuComponent,
            NotificationCenterComponent,
            UiPopoverComponent,
            UiSheetGrabComponent
        ],
        providers: [
            {
                provide: NotificationStore,
                useValue: {
                    unreadCount: signal(0),
                    mentionUnreadCount: signal(0),
                    groupedByProject: signal([]),
                    all: signal([])
                }
            },
            { provide: NotificationApi, useValue: {} }
        ]
    })
        .overrideComponent(NotificationCenterComponent, {
            set: { template: '<div class="notif-shell"></div>' }
        })
        .compileComponents();
    const fixture = TestBed.createComponent(NotificationMenuComponent);
    const row = document.createElement('div');
    Object.assign(row.style, {
        position: 'fixed',
        left: '0',
        bottom: '8rem',
        width: menuWidth,
        height: '2rem'
    });
    (fixture.nativeElement as HTMLElement).append(row);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    fixture.componentInstance.toggle(row);
    await fixture.whenStable();
    return vi.waitFor(() => {
        const box = document.querySelector('.cdk-overlay-pane')!.getBoundingClientRect();
        expect(box.left).toBeGreaterThanOrEqual(row.getBoundingClientRect().right);
        return box;
    });
}

describe('NotificationMenuComponent (browser)', () => {
    afterEach(() => page.viewport(1280, 800));

    it('shows no count at 0 and caps it at 99+', async () => {
        expect(await badge(0)).toBe('');
        TestBed.resetTestingModule();
        expect(await badge(7)).toBe('7');
        TestBed.resetTestingModule();
        expect(await badge(100)).toBe('99+');
    });

    // Half of these screens is too narrow for the groups and the list side by side.
    it.each([
        [820, 1180, '4.5rem'],
        [820, 1180, '12rem'],
        [1024, 768, '4.5rem'],
        [1024, 768, '12rem'],
        // Portrait 13-inch iPads are wider than the tablet range.
        [1032, 1376, '4.5rem'],
        [1032, 1376, '12rem']
    ])('opens 600px wide and whole on a %i × %i screen (menu %s)', async (width, height, menu) => {
        await page.viewport(width, height);

        const box = await openPanel(menu);

        expect(box.width).toBeGreaterThanOrEqual(600);
        expect(box.top).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width);
        expect(box.bottom).toBeLessThanOrEqual(height);
    });

    it('opens half of the screen wide on a desktop', async () => {
        await page.viewport(1600, 900);

        expect((await openPanel('12rem')).width).toBeGreaterThanOrEqual(800);
    });

    it('stays on the narrowest tablet beside the full menu', async () => {
        await page.viewport(769, 1024);

        expect((await openPanel('12rem')).right).toBeLessThanOrEqual(769);
    });

    const projects = ['Alpha', 'Beta', 'A project with a long name', 'Delta'].map((name, i) => ({
        idProject: i + 1,
        projectName: name,
        projectColor: '#123456',
        unreadCount: i + 1,
        notifications: []
    }));

    /** The whole notification center opened from a row of the menu. */
    async function openCenter(): Promise<{ menu: NotificationMenuComponent; row: HTMLElement }> {
        await TestBed.configureTestingModule({
            declarations: [
                NotificationMenuComponent,
                NotificationCenterComponent,
                NotificationCardStub
            ],
            imports: [UiModule, TranslateModule.forRoot(), TablerIconStub],
            providers: [
                provideRouter([]),
                {
                    provide: NotificationStore,
                    useValue: {
                        unreadCount: signal(10),
                        mentionUnreadCount: signal(1),
                        groupedByProject: signal(projects),
                        all: signal([{ idNotification: 1 }, { idNotification: 2 }])
                    }
                },
                { provide: NotificationApi, useValue: {} }
            ]
        }).compileComponents();
        const fixture = TestBed.createComponent(NotificationMenuComponent);
        const row = document.createElement('button');
        (fixture.nativeElement as HTMLElement).append(row);
        fixture.autoDetectChanges();
        fixture.componentInstance.toggle(row);
        await fixture.whenStable();
        return { menu: fixture.componentInstance, row };
    }

    const groups = (): HTMLElement[] => [
        ...document.querySelectorAll<HTMLElement>('.notification-group-btn')
    ];
    const close = (): HTMLElement | null =>
        document.querySelector<HTMLElement>('[data-testid="notification-close"] button');

    it('has no close button and finger-sized groups on a touch tablet', async () => {
        await page.viewport(820, 1180);
        await openCenter();
        const restore = applyTouchStyles();
        try {
            expect(close()).toBeNull();
            for (const button of document.querySelectorAll('.notif-shell button')) {
                const box = button.getBoundingClientRect();
                expect(box.height, button.outerHTML).toBeGreaterThanOrEqual(44);
            }
        } finally {
            restore();
        }
    });

    describe('on a phone', () => {
        beforeEach(() => page.viewport(390, 844));

        it('fills the screen and closes by its button', async () => {
            const { menu, row } = await openCenter();
            const box = await settledSheet();

            expect([box.x, box.y, box.width, box.height]).toEqual([0, 0, 390, 844]);
            const button = close()!.getBoundingClientRect();
            expect(button.width).toBeGreaterThanOrEqual(44);
            expect(button.height).toBeGreaterThanOrEqual(44);
            expect(button.right).toBeLessThanOrEqual(390);

            close()!.click();

            expect(menu.isOpen()).toBe(false);
            expect(document.activeElement).toBe(row);
        });

        it('lines the groups up above the list and scrolls them sideways', async () => {
            await openCenter();
            await settledSheet();

            const boxes = groups().map(group => group.getBoundingClientRect());
            const list = document.querySelector('app-notification-card')!.getBoundingClientRect();
            expect(boxes.length).toBe(6);
            for (const box of boxes) {
                expect(box.top).toBe(boxes[0].top);
                expect(box.height).toBeGreaterThanOrEqual(44);
                expect(box.bottom).toBeLessThanOrEqual(list.top);
            }
            expect(boxes[5].right).toBeGreaterThan(390);
            groups()[5].scrollIntoView();
            expect(groups()[5].getBoundingClientRect().right).toBeLessThanOrEqual(390);
            expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
        });

        it('shows the list to the bottom of the screen', async () => {
            await openCenter();
            await settledSheet();

            const shell = document.querySelector('.notif-shell')!.getBoundingClientRect();
            expect(shell.bottom).toBe(844);
            expect(shell.width).toBe(390);
        });
    });
});
