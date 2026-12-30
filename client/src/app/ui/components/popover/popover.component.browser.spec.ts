import { Component, ElementRef, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { page, userEvent } from 'vitest/browser';
import { applyReducedMotionStyles } from 'src/testing/media';
import { dragSheet, releaseSheet, settledSheet, sheetBackdrop, sheetPane } from 'src/testing/sheet';
import { FakeVisualViewport } from 'src/testing/visual-viewport';
import { UiModule } from '../../ui.module';
import { UiPopoverComponent } from './popover.component';
// The sheet is styled globally.
import 'src/styles.scss';

@Component({
    standalone: false,
    template: `
        <button #btn (click)="pop.toggle($event)">open</button>
        <ui-popover
            #pop
            [panelClass]="panelClass"
            [maxHeight]="maxHeight"
            [growAfterOpen]="growAfterOpen"
            [dismissable]="dismissable"
            (closed)="hideCount = hideCount + 1"
        >
            <div class="pop-content">Hello</div>
        </ui-popover>
    `
})
class HostComponent {
    public panelClass = '';
    public maxHeight: number | string | null = null;
    public growAfterOpen = false;
    public dismissable = true;
    public hideCount = 0;
}

@Component({
    standalone: false,
    template: `
        <button class="on-page" (click)="pagePopover.toggle($event)">page</button>
        <ui-popover #pagePopover><div class="page-content">page</div></ui-popover>
        <ui-drawer [(visible)]="isDrawerOpen" header="Drawer">
            <ng-template #content>
                <p class="drawer-text">text</p>
                <button class="in-drawer" (click)="drawerPopover.toggle($event)">drawer</button>
                <ui-popover #drawerPopover><div class="drawer-content">drawer</div></ui-popover>
            </ng-template>
        </ui-drawer>
    `
})
class DrawerHostComponent {
    public readonly isDrawerOpen = signal(true);
}

describe('UiPopoverComponent beside a drawer', () => {
    beforeEach(async () => {
        await page.viewport(1280, 800);
        await TestBed.configureTestingModule({
            declarations: [DrawerHostComponent],
            imports: [UiModule, TranslateModule.forRoot()],
            providers: [provideNoopAnimations()]
        }).compileComponents();
        const fixture = TestBed.createComponent(DrawerHostComponent);
        await fixture.whenStable();
    });

    it.each([
        ['the page', '.on-page', '.page-content'],
        ['the drawer', '.in-drawer', '.drawer-content']
    ])('opened from %s closes on a click into the drawer', async (_, opener, content) => {
        await userEvent.click(document.querySelector<HTMLElement>(opener)!);
        expect(document.querySelector(content)).not.toBeNull();

        await userEvent.click(document.querySelector('.drawer-text')!);

        expect(document.querySelector(content)).toBeNull();
    });
});

@Component({
    standalone: false,
    template: `
        <ui-dialog [visible]="true" header="Dialog">
            <p class="dialog-text">text</p>
            <button class="in-dialog" (click)="popover.toggle($event)">open</button>
            <ui-popover #popover>
                <div class="dialog-popover">
                    <button class="in-popover" (click)="inner.toggle($event)">inner</button>
                    <ui-popover #inner><div class="inner-content">inner</div></ui-popover>
                </div>
            </ui-popover>
        </ui-dialog>
    `
})
class DialogHostComponent {}

describe('UiPopoverComponent in a dialog', () => {
    beforeEach(async () => {
        await page.viewport(1280, 800);
        await TestBed.configureTestingModule({
            declarations: [DialogHostComponent],
            imports: [UiModule, TranslateModule.forRoot()],
            providers: [provideNoopAnimations()]
        }).compileComponents();
        const fixture = TestBed.createComponent(DialogHostComponent);
        await fixture.whenStable();
        await userEvent.click(document.querySelector('.in-dialog')!);
        expect(document.querySelector('.dialog-popover')).not.toBeNull();
    });

    it('closes on a click elsewhere in the dialog', async () => {
        await userEvent.click(document.querySelector('.dialog-text')!);

        expect(document.querySelector('.dialog-popover')).toBeNull();
        expect(document.querySelector('.dialog-text')).not.toBeNull();
    });

    it('stays open on a click into an overlay opened from it', async () => {
        await userEvent.click(document.querySelector('.in-popover')!);
        await userEvent.click(document.querySelector('.inner-content')!);

        expect(document.querySelector('.inner-content')).not.toBeNull();
        expect(document.querySelector('.dialog-popover')).not.toBeNull();
    });
});

describe('UiPopoverComponent (browser)', () => {
    function panel(): HTMLElement | null {
        return document.querySelector('.ui-popover');
    }
    function openButton(el: HTMLElement): HTMLElement {
        return el.querySelector('button') as HTMLElement;
    }
    function clickOutside(): void {
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [UiModule],
            providers: [provideNoopAnimations()]
        }).compileComponents();
    });

    function setup(configure?: (host: HostComponent) => void) {
        const fixture = TestBed.createComponent(HostComponent);
        configure?.(fixture.componentInstance);
        fixture.detectChanges();
        return fixture;
    }

    it('is closed initially', () => {
        setup();
        expect(panel()).toBeNull();
    });

    it('opens on toggle and projects its content into the overlay', () => {
        const fixture = setup();
        openButton(fixture.nativeElement).click();
        fixture.detectChanges();
        expect(panel()).not.toBeNull();
        expect(panel()!.querySelector('.pop-content')?.textContent).toContain('Hello');
    });

    it('toggles closed on a second toggle and emits onHide', () => {
        const fixture = setup();
        const btn = openButton(fixture.nativeElement);
        btn.click();
        fixture.detectChanges();
        btn.click();
        fixture.detectChanges();
        expect(panel()).toBeNull();
        expect(fixture.componentInstance.hideCount).toBe(1);
    });

    it('dismisses on an outside click and emits onHide', () => {
        const fixture = setup();
        openButton(fixture.nativeElement).click();
        fixture.detectChanges();
        clickOutside();
        fixture.detectChanges();
        expect(panel()).toBeNull();
        expect(fixture.componentInstance.hideCount).toBe(1);
    });

    it('dismisses on Escape', () => {
        const fixture = setup();
        openButton(fixture.nativeElement).click();
        fixture.detectChanges();
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        expect(panel()).toBeNull();
    });

    it('stays open on outside click when not dismissable', () => {
        const fixture = setup(host => (host.dismissable = false));
        openButton(fixture.nativeElement).click();
        fixture.detectChanges();
        clickOutside();
        fixture.detectChanges();
        expect(panel()).not.toBeNull();
        expect(fixture.componentInstance.hideCount).toBe(0);
    });

    it('applies panelClass to the overlay surface', () => {
        const fixture = setup(host => (host.panelClass = 'my-panel'));
        openButton(fixture.nativeElement).click();
        fixture.detectChanges();
        expect(document.querySelector('.ui-popover.my-panel')).not.toBeNull();
    });

    it('applies maxHeight to the overlay pane when provided', () => {
        const fixture = setup(host => (host.maxHeight = '50vh'));
        openButton(fixture.nativeElement).click();
        fixture.detectChanges();
        const pane = document.querySelector('.cdk-overlay-pane') as HTMLElement;
        expect(pane).not.toBeNull();
        expect(pane.style.maxHeight).toBe('50vh');
    });

    it('does not set maxHeight on the overlay pane when not provided', () => {
        const fixture = setup();
        openButton(fixture.nativeElement).click();
        fixture.detectChanges();
        const pane = document.querySelector('.cdk-overlay-pane') as HTMLElement;
        expect(pane).not.toBeNull();
        expect(pane.style.maxHeight).toBeFalsy();
    });

    it('does not dismiss when clicking inside the panel', () => {
        const fixture = setup();
        openButton(fixture.nativeElement).click();
        fixture.detectChanges();
        const content = panel()!.querySelector('.pop-content') as HTMLElement;
        content.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        content.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();
        expect(panel()).not.toBeNull();
        expect(fixture.componentInstance.hideCount).toBe(0);
    });
});

describe('UiPopoverComponent suppressUntilNextPointerDown (browser)', () => {
    @Component({
        standalone: false,
        template: `
            <div #anchor class="anchor">anchor</div>
            <ui-popover #pop (closed)="hideCount = hideCount + 1">
                <div class="pop-content">Hello</div>
            </ui-popover>
        `
    })
    class SuppressHostComponent {
        public hideCount = 0;
        private readonly pop = viewChild.required<UiPopoverComponent>('pop');
        private readonly anchor = viewChild.required<ElementRef<HTMLElement>>('anchor');
        public open(): void {
            this.pop().show(this.anchor().nativeElement, this.anchor().nativeElement, true);
        }
    }

    function panel(): HTMLElement | null {
        return document.querySelector('.ui-popover');
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [SuppressHostComponent],
            imports: [UiModule],
            providers: [provideNoopAnimations()]
        }).compileComponents();
    });

    it('stays open through an auxclick on an ancestor of the exclude element', () => {
        const fixture = TestBed.createComponent(SuppressHostComponent);
        fixture.detectChanges();
        fixture.componentInstance.open();
        fixture.detectChanges();
        expect(panel()).not.toBeNull();

        // The trailing auxclick of the opening right-click — target is an
        // ancestor (document.body), which dismissExcludeEl.contains() returns
        // false for. Without suppression this would close the popover.
        document.body.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 2 }));
        fixture.detectChanges();
        expect(panel()).not.toBeNull();
    });

    it('closes on a genuine outside click after pointerdown re-arms', () => {
        const fixture = TestBed.createComponent(SuppressHostComponent);
        fixture.detectChanges();
        fixture.componentInstance.open();
        fixture.detectChanges();

        // A genuine outside click: pointerdown (clears suppression) → click.
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        fixture.detectChanges();
        expect(panel()).toBeNull();
    });
});

describe('UiPopoverComponent on a phone (browser)', () => {
    @Component({
        standalone: false,
        template: `
            <button class="opener" (click)="pop.toggle($event)">open</button>
            <ui-popover
                #pop
                maxHeight="50vh"
                [dismissable]="dismissable"
                (closed)="hideCount = hideCount + 1"
            >
                <input class="first" />
                <button class="last" (click)="pop.hide()">done</button>
            </ui-popover>
        `
    })
    class SheetHostComponent {
        public dismissable = true;
        public hideCount = 0;
        public readonly pop = viewChild.required<UiPopoverComponent>('pop');
    }

    beforeEach(async () => {
        await page.viewport(390, 844);
        await TestBed.configureTestingModule({
            declarations: [SheetHostComponent],
            imports: [UiModule],
            providers: [provideNoopAnimations()]
        }).compileComponents();
    });

    afterEach(() => page.viewport(1280, 800));

    const panel = (): HTMLElement | null => document.querySelector('.ui-popover');
    const inside = (selector: string): HTMLElement =>
        panel()!.querySelector<HTMLElement>(selector)!;

    function open(dismissable = true) {
        const fixture = TestBed.createComponent(SheetHostComponent);
        fixture.componentInstance.dismissable = dismissable;
        fixture.autoDetectChanges();
        const opener = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
            '.opener'
        )!;
        opener.click();
        return { fixture, host: fixture.componentInstance, opener };
    }

    it('covers the width at the bottom', async () => {
        open();
        const box = await settledSheet();

        expect([box.left, box.width, box.bottom]).toEqual([0, 390, 844]);
        expect(panel()!.getBoundingClientRect().width).toBe(390);
    });

    it('stays above the on-screen keyboard while a field of it is being typed in', async () => {
        const keyboard = new FakeVisualViewport();
        const restore = keyboard.install();
        try {
            open();
            await settledSheet();

            keyboard.showKeyboard(300);
            await vi.waitFor(() => expect(sheetPane()!.getBoundingClientRect().bottom).toBe(544));

            keyboard.hideKeyboard();
            await vi.waitFor(() => expect(sheetPane()!.getBoundingClientRect().bottom).toBe(844));
        } finally {
            restore();
        }
    });

    it('closes on a tap beside it and gives the focus back', async () => {
        const { host, opener } = open();
        await settledSheet();

        await userEvent.click(sheetBackdrop()!, { position: { x: 100, y: 50 } });

        expect(panel()).toBeNull();
        expect(sheetBackdrop()).toBeNull();
        expect(host.hideCount).toBe(1);
        expect(document.activeElement).toBe(opener);
    });

    it('stays open through a tap inside a date picker or dialog opened above it', async () => {
        const { host } = open();
        await settledSheet();
        // A date picker or dialog opened from the sheet, which does not watch taps outside itself.
        const pane = document.createElement('div');
        pane.className = 'cdk-overlay-pane';
        const day = document.createElement('button');
        day.textContent = '12';
        pane.appendChild(day);
        document.querySelector('.cdk-overlay-container')!.appendChild(pane);
        try {
            day.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
            day.dispatchEvent(new MouseEvent('click', { bubbles: true }));

            expect(panel()).not.toBeNull();
            expect(host.hideCount).toBe(0);
        } finally {
            pane.remove();
        }
    });

    it('closes on Escape and gives the focus back', async () => {
        const { opener } = open();

        await userEvent.keyboard('{Escape}');

        expect(panel()).toBeNull();
        expect(document.activeElement).toBe(opener);
    });

    it('closes on Escape that its content has handled too', async () => {
        // An inline flatpickr calendar calls preventDefault on every Escape.
        open();
        await settledSheet();
        inside('.first').addEventListener('keydown', event => event.preventDefault());
        inside('.first').focus();

        await userEvent.keyboard('{Escape}');

        expect(panel()).toBeNull();
    });

    it('closes when dragged down, not on a short drag', () => {
        const { host, opener } = open();

        dragSheet(40);
        releaseSheet();
        expect(panel()).not.toBeNull();

        dragSheet(120);
        releaseSheet();
        expect(panel()).toBeNull();
        expect(host.hideCount).toBe(1);
        expect(document.activeElement).toBe(opener);
    });

    it('gives the focus back when its content closes it', async () => {
        const { opener } = open();
        await settledSheet();

        await userEvent.click(inside('.last'));

        expect(panel()).toBeNull();
        expect(document.activeElement).toBe(opener);
    });

    it('leaves the focus alone when it has moved on before closing', () => {
        const { host } = open();
        const elsewhere = document.createElement('div');
        elsewhere.className = 'cdk-overlay-pane';
        const field = document.createElement('input');
        elsewhere.append(field);
        document.body.append(elsewhere);
        try {
            field.focus();
            host.pop().hide();

            expect(document.activeElement).toBe(field);
        } finally {
            elsewhere.remove();
        }
    });

    it('keeps Tab inside', async () => {
        open();
        await settledSheet();

        const seen: (Element | null)[] = [];
        for (let i = 0; i < 5; i++) {
            await userEvent.keyboard('{Tab}');
            seen.push(document.activeElement);
        }

        expect(seen).toContain(inside('.first'));
        expect(seen).toContain(inside('.last'));
        for (const element of seen) {
            expect(panel()!.contains(element), element?.outerHTML).toBe(true);
        }
    });

    it('cannot be dismissed when pinned', async () => {
        const { host } = open(false);
        await settledSheet();

        await userEvent.click(sheetBackdrop()!, { position: { x: 100, y: 50 } });
        await userEvent.keyboard('{Escape}');

        expect(panel()).not.toBeNull();
        expect(document.querySelector('.ui-sheet-grab')).toBeNull();
        expect(host.hideCount).toBe(0);
    });

    it('stays through the end of the long press that opened it', async () => {
        const { host, opener, fixture } = open();
        host.pop().hide();
        host.pop().show(opener, opener, true);
        fixture.detectChanges();
        await settledSheet();

        for (const type of ['auxclick', 'contextmenu', 'click']) {
            sheetBackdrop()!.dispatchEvent(new MouseEvent(type, { bubbles: true }));
        }
        expect(panel()).not.toBeNull();

        await userEvent.click(sheetBackdrop()!, { position: { x: 100, y: 50 } });
        expect(panel()).toBeNull();
    });

    it('does not animate for people who reduce motion', () => {
        open();
        expect(getComputedStyle(sheetPane()!).animationDuration).not.toBe('0s');

        const restore = applyReducedMotionStyles();
        try {
            expect(getComputedStyle(sheetPane()!).animationDuration).toBe('0s');
        } finally {
            restore();
        }
    });

    it.each([
        ['phone to desktop', 390, 1280],
        ['desktop to phone', 1280, 390]
    ])('closes when the device turns from %s', async (_, from, to) => {
        await page.viewport(from, 844);
        const { host } = open();
        expect(panel()).not.toBeNull();

        await page.viewport(to, 844);

        await vi.waitFor(() => expect(panel()).toBeNull());
        expect(sheetBackdrop()).toBeNull();
        expect(host.hideCount).toBe(1);
    });
});
