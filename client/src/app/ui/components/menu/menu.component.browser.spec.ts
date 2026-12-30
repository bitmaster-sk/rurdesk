import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router, provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { page, userEvent } from 'vitest/browser';
import { applyReducedMotionStyles } from 'src/testing/media';
import { dragSheet, releaseSheet, settledSheet, sheetBackdrop, sheetPane } from 'src/testing/sheet';
import { applyTouchStyles } from 'src/testing/touch';
import { UiModule } from '../../ui.module';
import { UiOverlayPlacement } from '../../util/ui-overlay-position';
import { UiMenuItem } from './menu-item.model';
// The sheet is styled globally.
import 'src/styles.scss';

/** Minimal static catalogue so `| translate` resolves keys in tests. */
const TRANSLATIONS: Record<string, string> = {
    'MENU.RENAME': 'Rename',
    'MENU.GROUP': 'Actions'
};

interface HostMenuItem extends UiMenuItem {
    tablerIcon?: string;
}

@Component({
    standalone: false,
    template: `
        <button #trigger (click)="menu.toggle($event)">open</button>
        <ui-menu #menu [panelClass]="panelClass" [placement]="placement" [model]="model">
            @if (useTemplate) {
                <ng-template #item let-item>
                    <span class="custom-row">★ {{ item.label }}</span>
                </ng-template>
            }
        </ui-menu>
    `
})
class HostComponent {
    public panelClass = '';
    public placement: UiOverlayPlacement = 'below';
    public useTemplate = false;
    public lastCommand = '';
    public model: HostMenuItem[] = [
        { label: 'Rename', command: () => (this.lastCommand = 'Rename') },
        { label: 'Delete', command: () => (this.lastCommand = 'Delete') }
    ];
}

describe('UiMenuComponent (browser)', () => {
    function panel(): HTMLElement | null {
        return document.querySelector('.ui-menu');
    }
    function items(): HTMLElement[] {
        return Array.from(document.querySelectorAll<HTMLElement>('.ui-menu [role="menuitem"]'));
    }
    function trigger(el: HTMLElement): HTMLElement {
        return el.querySelector('button') as HTMLElement;
    }
    function key(k: string): void {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [UiModule, TranslateModule.forRoot()],
            providers: [provideNoopAnimations(), provideRouter([])]
        }).compileComponents();

        TestBed.inject(TranslateService).setTranslation('en', TRANSLATIONS);
        TestBed.inject(TranslateService).use('en');
    });

    async function open(configure?: (host: HostComponent) => void) {
        const fixture = TestBed.createComponent(HostComponent);
        configure?.(fixture.componentInstance);
        fixture.detectChanges();
        trigger(fixture.nativeElement).click();
        fixture.detectChanges();
        await Promise.resolve(); // flush queueMicrotask focus-first
        fixture.detectChanges();
        return fixture;
    }

    it('is closed initially', () => {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        expect(panel()).toBeNull();
    });

    it('opens on toggle and renders one menuitem per item', async () => {
        await open();
        expect(panel()).not.toBeNull();
        expect(items().length).toBe(2);
        expect(items()[0].tagName).toBe('BUTTON'); // command → <button>
    });

    it('toggles closed on a second toggle', async () => {
        const fixture = await open();
        trigger(fixture.nativeElement).click();
        fixture.detectChanges();
        expect(panel()).toBeNull();
    });

    it('runs command and closes on click', async () => {
        const fixture = await open();
        items()[1].click();
        fixture.detectChanges();
        expect(fixture.componentInstance.lastCommand).toBe('Delete');
        expect(panel()).toBeNull();
    });

    it('renders routerLink items as <a role="menuitem">', async () => {
        await open(h => (h.model = [{ label: 'Home', routerLink: ['/'] }]));
        expect(items()[0].tagName).toBe('A');
        expect(items()[0].getAttribute('href')).toBe('/');
    });

    it('marks the item of the current page with aria-current', async () => {
        await TestBed.inject(Router).navigateByUrl('/');
        await open(
            h =>
                (h.model = [
                    { label: 'Home', routerLink: ['/'] },
                    { label: 'Other', routerLink: ['/other'] }
                ])
        );
        await vi.waitFor(() => expect(items()[0].getAttribute('aria-current')).toBe('page'));
        expect(items()[1].hasAttribute('aria-current')).toBe(false);
    });

    it('keeps a long list at its top when it focuses the first item', async () => {
        // The first item is focused before the overlay is laid out; the panel is only a few
        // pixels tall then, and a scrolling focus would leave the list scrolled down.
        const squeeze = document.createElement('style');
        squeeze.textContent = '.ui-menu { max-height: 9px; overflow-y: auto; }';
        document.head.append(squeeze);
        try {
            await open(
                h =>
                    (h.model = [
                        { labelKey: 'MENU.GROUP', items: [{ label: 'First', command: () => {} }] }
                    ])
            );
            await vi.waitFor(() => expect(document.activeElement).toBe(items()[0]));
            expect(panel()!.scrollTop).toBe(0);
        } finally {
            squeeze.remove();
        }
    });

    it('opens under the trigger by default', async () => {
        const fixture = await open();
        const button = trigger(fixture.nativeElement).getBoundingClientRect();
        const menu = panel()!.getBoundingClientRect();
        expect(menu.top).toBeGreaterThanOrEqual(button.bottom);
        expect(menu.left).toBeLessThan(button.right);
    });

    it('opens beside the trigger with placement right', async () => {
        const fixture = await open(h => (h.placement = 'right'));
        const button = trigger(fixture.nativeElement).getBoundingClientRect();
        expect(panel()!.getBoundingClientRect().left).toBeGreaterThanOrEqual(button.right);
    });

    it('renders a group as role=group with aria-label; empty group is header-only', async () => {
        await open(
            h =>
                (h.model = [
                    { label: 'Projects', items: [{ label: 'Alpha', routerLink: ['/'] }] },
                    { label: 'Teams', items: [] }
                ])
        );
        const group = document.querySelector('.ui-menu [role="group"]');
        expect(group?.getAttribute('aria-label')).toBe('Projects');
        // two group headers rendered, but only the non-empty group has a menuitem
        expect(document.querySelectorAll('.ui-menu .ui-menu-group-label').length).toBe(2);
        expect(items().length).toBe(1);
    });

    it('renders separators and skips them as menuitems', async () => {
        await open(
            h =>
                (h.model = [
                    { label: 'A', command: () => {} },
                    { separator: true },
                    { label: 'B', command: () => {} }
                ])
        );
        expect(document.querySelectorAll('.ui-menu [role="separator"]').length).toBe(1);
        expect(items().length).toBe(2);
    });

    it('projects a custom #item template into the interior', async () => {
        await open(h => (h.useTemplate = true));
        expect(items()[0].querySelector('.custom-row')?.textContent).toContain('★ Rename');
    });

    it('dismisses on outside click and on Escape', async () => {
        const fixture = await open();
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();
        expect(panel()).toBeNull();

        const fixture2 = await open();
        key('Escape');
        fixture2.detectChanges();
        expect(panel()).toBeNull();
    });

    it('applies panelClass to the overlay pane', async () => {
        await open(h => (h.panelClass = 'user-menu'));
        expect(document.querySelector('.cdk-overlay-pane.user-menu')).not.toBeNull();
    });

    // D1 — restore focus to the trigger on Escape
    it('returns focus to the trigger on Escape', async () => {
        const fixture = await open();
        key('Escape');
        fixture.detectChanges();
        expect(document.activeElement).toBe(trigger(fixture.nativeElement));
    });

    // D5 — arrow navigation reaches every leaf across nested groups
    it('ArrowDown walks every menuitem across groups', async () => {
        await open(
            h =>
                (h.model = [
                    {
                        label: 'G1',
                        items: [
                            { label: 'a', command: () => {} },
                            { label: 'b', command: () => {} }
                        ]
                    },
                    { label: 'G2', items: [{ label: 'c', command: () => {} }] }
                ])
        );
        const rows = items();
        expect(rows.length).toBe(3);
        expect(document.activeElement).toBe(rows[0]); // focus-first
        key('ArrowDown');
        expect(document.activeElement).toBe(rows[1]);
        key('ArrowDown');
        expect(document.activeElement).toBe(rows[2]); // crossed from G1 into G2
        key('ArrowDown');
        expect(document.activeElement).toBe(rows[0]); // wraps
    });

    // D4 — Space activates the focused row (single path) and closes
    it('activates the focused command row on Space and closes', async () => {
        const fixture = await open();
        expect(document.activeElement).toBe(items()[0]);
        key(' ');
        fixture.detectChanges();
        expect(fixture.componentInstance.lastCommand).toBe('Rename');
        expect(panel()).toBeNull();
    });

    describe('with a chosen item', () => {
        function radios(): HTMLElement[] {
            return Array.from(
                document.querySelectorAll<HTMLElement>('.ui-menu [role="menuitemradio"]')
            );
        }
        const chosen = (h: HostComponent): void => {
            h.model = [
                { label: 'All', isChecked: true, command: () => (h.lastCommand = 'All') },
                { label: 'Time', isChecked: false, command: () => (h.lastCommand = 'Time') }
            ];
        };

        it('marks the chosen item', async () => {
            await open(chosen);

            expect(radios().map(row => row.getAttribute('aria-checked'))).toEqual([
                'true',
                'false'
            ]);
            expect(document.querySelectorAll('.ui-menu-item-check').length).toBe(1);
            expect(radios()[0].querySelector('.ui-menu-item-check')).not.toBeNull();
            expect(radios()[0].classList).toContain('ui-menu-item--active');
            expect(radios()[1].classList).not.toContain('ui-menu-item--active');
        });

        it('arrow keys reach radio items', async () => {
            await open(chosen);

            expect(document.activeElement).toBe(radios()[0]);
            key('ArrowDown');
            expect(document.activeElement).toBe(radios()[1]);
        });

        it('runs the command of a radio item', async () => {
            const fixture = await open(chosen);
            radios()[1].click();
            fixture.detectChanges();

            expect(fixture.componentInstance.lastCommand).toBe('Time');
            expect(panel()).toBeNull();
        });
    });

    it('plain items keep role menuitem and no aria-checked', async () => {
        await open();

        expect(items().length).toBe(2);
        expect(items().every(row => !row.hasAttribute('aria-checked'))).toBe(true);
        expect(document.querySelector('.ui-menu-item-check')).toBeNull();
    });

    it('renders labelKey items via the translate pipe', async () => {
        await open(
            h =>
                (h.model = [
                    {
                        labelKey: 'MENU.GROUP',
                        items: [{ labelKey: 'MENU.RENAME', command: () => {} }]
                    }
                ])
        );
        const headers = document.querySelectorAll('.ui-menu-group-label');
        expect(headers[0]?.textContent?.trim()).toBe('Actions');
        const labels = document.querySelectorAll('.ui-menu-item-label');
        expect(labels[0]?.textContent?.trim()).toBe('Rename');
    });

    it('prefers labelKey over label for the track key', async () => {
        // Two items with the same label but different labelKeys must not collide.
        await open(
            h =>
                (h.model = [
                    { labelKey: 'MENU.RENAME', label: 'x', command: () => {} },
                    { labelKey: 'MENU.GROUP', label: 'x', command: () => {} }
                ])
        );
        expect(items().length).toBe(2);
    });

    it('stays anchored above a phone', async () => {
        await open();

        expect(sheetPane()).toBeNull();
        expect(sheetBackdrop()).toBeNull();
    });

    it('has finger-sized rows on a touch screen of any width', async () => {
        await open();
        expect(items()[0].getBoundingClientRect().height).toBeLessThan(44);

        const restore = applyTouchStyles();
        try {
            expect(items()[0].getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
        } finally {
            restore();
        }
    });

    describe('on a phone', () => {
        beforeEach(() => page.viewport(390, 844));

        afterEach(() => page.viewport(1280, 800));

        it('covers the width at the bottom with finger-sized rows', async () => {
            await open();
            const box = await settledSheet();

            expect([box.left, box.width, box.bottom]).toEqual([0, 390, 844]);
            expect(panel()!.getBoundingClientRect().width).toBe(390);
            for (const row of items()) {
                expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
            }
        });

        it('scrolls a long list inside 80% of the screen', async () => {
            await open(
                h =>
                    (h.model = Array.from({ length: 40 }, (_, i) => ({
                        label: `Row ${i}`,
                        command: () => {}
                    })))
            );
            const box = await settledSheet();

            expect(box.height).toBeLessThanOrEqual(844 * 0.8 + 1);
            expect(box.bottom).toBe(844);
            expect(panel()!.scrollHeight).toBeGreaterThan(panel()!.clientHeight);
            items()[39].scrollIntoView();
            expect(items()[39].getBoundingClientRect().bottom).toBeLessThanOrEqual(844);
        });

        it('closes on a tap beside it and gives the focus back', async () => {
            const fixture = await open();
            await settledSheet();

            await userEvent.click(sheetBackdrop()!, { position: { x: 100, y: 50 } });

            expect(panel()).toBeNull();
            expect(sheetBackdrop()).toBeNull();
            expect(document.activeElement).toBe(trigger(fixture.nativeElement));
        });

        it('closes on Escape and gives the focus back', async () => {
            const fixture = await open();

            key('Escape');

            expect(panel()).toBeNull();
            expect(document.activeElement).toBe(trigger(fixture.nativeElement));
        });

        it('closes when dragged down, not on a short drag', async () => {
            const fixture = await open();

            dragSheet(40);
            releaseSheet();
            expect(panel()).not.toBeNull();

            dragSheet(120);
            releaseSheet();
            expect(panel()).toBeNull();
            expect(document.activeElement).toBe(trigger(fixture.nativeElement));
        });

        it('keeps the arrows, Home and End', async () => {
            await open();
            expect(document.activeElement).toBe(items()[0]);

            key('ArrowDown');
            expect(document.activeElement).toBe(items()[1]);
            key('ArrowDown');
            expect(document.activeElement).toBe(items()[0]);
            key('End');
            expect(document.activeElement).toBe(items()[1]);
            key('Home');
            expect(document.activeElement).toBe(items()[0]);
        });

        it('runs the command of a tapped row and closes', async () => {
            const fixture = await open();
            await settledSheet();

            await userEvent.click(items()[1]);

            expect(fixture.componentInstance.lastCommand).toBe('Delete');
            expect(panel()).toBeNull();
        });

        it('does not animate for people who reduce motion', async () => {
            await open();
            expect(getComputedStyle(sheetPane()!).animationDuration).not.toBe('0s');

            const restore = applyReducedMotionStyles();
            try {
                expect(getComputedStyle(sheetPane()!).animationDuration).toBe('0s');
                expect(getComputedStyle(sheetPane()!).transitionDuration).toBe('0s');
            } finally {
                restore();
            }
        });

        it.each([
            ['phone to desktop', 390, 1280],
            ['desktop to phone', 1280, 390]
        ])('closes when the device turns from %s', async (_, from, to) => {
            await page.viewport(from, 844);
            const fixture = await open();
            fixture.autoDetectChanges();

            await page.viewport(to, 844);

            await vi.waitFor(() => expect(panel()).toBeNull());
            expect(sheetBackdrop()).toBeNull();
        });
    });

    it('shows a disabled item that neither runs nor takes the focus', async () => {
        let last = '';
        await open(host => {
            host.model = [
                { label: 'First', isDisabled: true, command: () => (last = 'First') },
                { label: 'Second', command: () => (last = 'Second') }
            ];
        });
        await Promise.resolve();
        const [first, second] = items();
        expect((first as HTMLButtonElement).disabled).toBe(true);
        expect(document.activeElement).toBe(second);

        first.click();
        expect(last).toBe('');
        key('ArrowDown');
        expect(document.activeElement).toBe(second);
    });
});
