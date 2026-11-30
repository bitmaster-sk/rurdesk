import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { UiPopoverComponent } from 'src/app/ui/components/popover/popover.component';
import { NotificationApi } from '../../api/notification.api.service';
import { NotificationStore } from '../../store/notification.store';
import { NotificationCenterComponent } from '../notification-center/notification-center.component';
import { NotificationMenuComponent } from './notification-menu.component';
// The overlay geometry lives in the global styles.
import 'src/styles.scss';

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
        declarations: [NotificationMenuComponent, NotificationCenterComponent, UiPopoverComponent],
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
});
