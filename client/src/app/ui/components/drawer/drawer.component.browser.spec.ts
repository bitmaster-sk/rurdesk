import { Component, OnDestroy, OnInit, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { applyReducedMotionStyles } from 'src/testing/media';
import { smallTargets } from 'src/testing/touch';
import { UiModule } from '../../ui.module';
// The drawer is styled globally.
import 'src/styles.scss';

const created = vi.fn();
const destroyed = vi.fn();

@Component({
    selector: 'test-drawer-child',
    standalone: false,
    template: `
        <span class="child">child</span>
    `
})
class ChildComponent implements OnInit, OnDestroy {
    public ngOnInit(): void {
        created();
    }
    public ngOnDestroy(): void {
        destroyed();
    }
}

@Component({
    standalone: false,
    template: `
        <button class="opener" (click)="isOpen.set(true)">open</button>
        <input class="page-field" />
        @if (isRendered()) {
            <ui-drawer
                [(visible)]="isOpen"
                [header]="header()"
                [ariaLabel]="ariaLabel()"
                [width]="width()"
                [flush]="isFlush()"
                (closed)="closed()"
            >
                <ng-template #headerExtra><span class="extra">Live</span></ng-template>
                <ng-template #content>
                    <test-drawer-child />
                    <p class="text">text</p>
                    <input class="field" (blur)="blurred()" />
                    @if (hasInitialFocus()) {
                        <button class="initial" cdkFocusInitial>initial</button>
                    }
                    <button class="open-dialog" (click)="isDialogOpen.set(true)">dialog</button>
                    <ui-dialog [(visible)]="isDialogOpen" header="Nested">
                        <button class="in-dialog">in dialog</button>
                        <ng-template #footer>
                            <span class="dialog-foot">dialog foot</span>
                        </ng-template>
                    </ui-dialog>
                </ng-template>
                @if (hasFooter()) {
                    <ng-template #footer><span class="foot">foot</span></ng-template>
                }
            </ui-drawer>
        }
    `
})
class HostComponent {
    public readonly isOpen = signal(false);
    public readonly isRendered = signal(true);
    public readonly isDialogOpen = signal(false);
    public readonly header = signal<string | undefined>('Activity');
    public readonly ariaLabel = signal<string | undefined>(undefined);
    public readonly width = signal<string | undefined>(undefined);
    public readonly isFlush = signal(false);
    public readonly hasFooter = signal(false);
    public readonly hasInitialFocus = signal(false);
    public readonly closed = vi.fn();
    public readonly blurred = vi.fn();
}

@Component({
    standalone: false,
    template: `
        <button class="opener" (click)="isFirst.set(true)">first</button>
        <button class="page-second" (click)="isSecond.set(true)">second</button>
        <ui-drawer [(visible)]="isFirst" header="First" (closed)="firstClosed()">
            <ng-template #content>
                <button class="next" (click)="isSecond.set(true)">next</button>
            </ng-template>
        </ui-drawer>
        <ui-drawer [(visible)]="isSecond" header="Second" (closed)="secondClosed()" />
    `
})
class TwoDrawersComponent {
    public readonly isFirst = signal(false);
    public readonly isSecond = signal(false);
    public readonly firstClosed = vi.fn();
    public readonly secondClosed = vi.fn();
}

describe('UiDrawerComponent', () => {
    let fixture: ComponentFixture<HostComponent>;
    let host: HostComponent;

    const drawer = (): HTMLElement | null => document.querySelector('.ui-drawer');
    const inDrawer = <T extends HTMLElement = HTMLElement>(selector: string): T | null =>
        document.querySelector<T>(`.ui-drawer ${selector}`);
    const onPage = (selector: string): HTMLElement =>
        (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(selector)!;

    beforeEach(async () => {
        created.mockClear();
        destroyed.mockClear();
        await page.viewport(1280, 800);
        await TestBed.configureTestingModule({
            declarations: [HostComponent, ChildComponent, TwoDrawersComponent],
            imports: [UiModule, TranslateModule.forRoot()]
        }).compileComponents();
        fixture = TestBed.createComponent(HostComponent);
        host = fixture.componentInstance;
    });

    afterEach(async () => {
        fixture.destroy();
        await page.viewport(1280, 800);
    });

    async function settle(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        await Promise.all(
            drawer()
                ?.getAnimations()
                .map(animation => animation.finished) ?? []
        );
    }

    async function open(configure?: (host: HostComponent) => void): Promise<void> {
        configure?.(host);
        await settle();
        const opener = onPage('.opener');
        opener.focus();
        opener.click();
        await settle();
    }

    describe('opening and closing', () => {
        it('creates the content only when it opens', async () => {
            await settle();
            expect(drawer()).toBeNull();
            expect(created).not.toHaveBeenCalled();

            await open();

            expect(inDrawer('.child')).not.toBeNull();
            expect(created).toHaveBeenCalledTimes(1);
        });

        it('opens when it is visible from the start', async () => {
            host.isOpen.set(true);
            await settle();
            expect(drawer()).not.toBeNull();
        });

        it('shows the title, the extra of the header, the content and the footer', async () => {
            await open(h => h.hasFooter.set(true));

            expect(inDrawer('.ui-drawer__title')!.textContent.trim()).toBe('Activity');
            expect(inDrawer('.ui-drawer__header .extra')).not.toBeNull();
            expect(inDrawer('.ui-drawer__content .text')).not.toBeNull();
            expect(inDrawer('.ui-drawer__footer .foot')).not.toBeNull();
        });

        it('does not take the footer of a dialog inside it for its own', async () => {
            await open();
            expect(inDrawer('.ui-drawer__footer')).toBeNull();
            expect(document.querySelector('.ui-drawer .dialog-foot')).toBeNull();
        });

        it('closes on × once, with the content gone', async () => {
            await open();

            inDrawer('.ui-drawer__close')!.click();
            await settle();

            expect(drawer()).toBeNull();
            expect(host.isOpen()).toBe(false);
            expect(host.closed).toHaveBeenCalledTimes(1);
            expect(destroyed).toHaveBeenCalledTimes(1);
        });

        it('reports a close made through visible once', async () => {
            await open();

            host.isOpen.set(false);
            await settle();

            expect(drawer()).toBeNull();
            expect(host.closed).toHaveBeenCalledTimes(1);
        });

        it('leaves with its host without reporting a close', async () => {
            await open();

            host.isRendered.set(false);
            await settle();

            expect(drawer()).toBeNull();
            expect(document.querySelector('.ui-drawer-pane')).toBeNull();
            expect(host.closed).not.toHaveBeenCalled();
        });

        it('is a dialog named by its header, else by ariaLabel', async () => {
            await open();
            expect(drawer()!.getAttribute('role')).toBe('dialog');
            const title = document.getElementById(drawer()!.getAttribute('aria-labelledby')!)!;
            expect(title.textContent.trim()).toBe('Activity');

            host.header.set(undefined);
            host.ariaLabel.set('Run detail');
            await settle();

            expect(drawer()!.hasAttribute('aria-labelledby')).toBe(false);
            expect(drawer()!.getAttribute('aria-label')).toBe('Run detail');
        });
    });

    describe('layout', () => {
        it('is on the right over the full height, 34rem wide', async () => {
            await open();

            const box = drawer()!.getBoundingClientRect();
            const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
            expect(box.right).toBe(document.documentElement.clientWidth);
            expect(box.top).toBe(0);
            expect(box.height).toBe(800);
            expect(box.width).toBeCloseTo(34 * rem, 0);
        });

        it('takes the given width, at most the window', async () => {
            await open(h => h.width.set('300px'));
            expect(drawer()!.getBoundingClientRect().width).toBe(300);

            host.width.set('3000px');
            await settle();

            expect(drawer()!.getBoundingClientRect().left).toBe(0);
        });

        it('drops the padding of flush content', async () => {
            await open();
            const content = inDrawer('.ui-drawer__content')!;
            expect(getComputedStyle(content).paddingLeft).not.toBe('0px');

            host.isFlush.set(true);
            await settle();

            expect(getComputedStyle(content).padding).toBe('0px');
        });

        it('slides in, but not with reduced motion', async () => {
            await open();
            expect(getComputedStyle(drawer()!).animationName).not.toBe('none');

            const undo = applyReducedMotionStyles();
            try {
                expect(getComputedStyle(drawer()!).animationName).toBe('none');
            } finally {
                undo();
            }
        });
    });

    describe.each([
        ['a desktop', 1280],
        ['a phone', 375]
    ])('first focus on %s', (_, width) => {
        beforeEach(() => page.viewport(width, 800));

        it('goes to the panel', async () => {
            await open();
            expect(document.activeElement).toBe(drawer());
        });

        it('goes to the element marked for it', async () => {
            await open(h => h.hasInitialFocus.set(true));
            expect(document.activeElement).toBe(inDrawer('.initial'));
        });
    });

    describe('beside the page', () => {
        it('leaves the page usable and stays open', async () => {
            await open();
            expect(drawer()!.hasAttribute('aria-modal')).toBe(false);

            await userEvent.click(onPage('.page-field'));
            await settle();

            expect(document.activeElement).toBe(onPage('.page-field'));
            expect(drawer()).not.toBeNull();
        });

        it('closes on Escape from inside and gives the focus back', async () => {
            await open();
            inDrawer('.field')!.focus();

            await userEvent.keyboard('{Escape}');
            await settle();

            expect(drawer()).toBeNull();
            expect(document.activeElement).toBe(onPage('.opener'));
        });

        it('closes on Escape when nothing has the focus and gives it back', async () => {
            await open();
            (document.activeElement as HTMLElement).blur();
            expect(document.activeElement).toBe(document.body);

            await userEvent.keyboard('{Escape}');
            await settle();

            expect(drawer()).toBeNull();
            expect(document.activeElement).toBe(onPage('.opener'));
        });

        it('ignores Escape pressed in a field of the page', async () => {
            await open();
            onPage('.page-field').focus();

            await userEvent.keyboard('{Escape}');
            await settle();

            expect(drawer()).not.toBeNull();
        });

        it('ignores Escape its content has handled', async () => {
            await open();
            inDrawer('.field')!.addEventListener('keydown', event => event.preventDefault());
            inDrawer('.field')!.focus();

            await userEvent.keyboard('{Escape}');
            await settle();

            expect(drawer()).not.toBeNull();
        });

        it('leaves Escape to a dialog opened above it', async () => {
            await open();
            inDrawer('.open-dialog')!.click();
            await settle();

            await userEvent.keyboard('{Escape}');
            await settle();

            expect(document.querySelector('.ui-dialog')).toBeNull();
            expect(drawer()).not.toBeNull();
        });

        it('does not take the focus from the page when it closes', async () => {
            await open();
            onPage('.page-field').focus();

            host.isOpen.set(false);
            await settle();

            expect(document.activeElement).toBe(onPage('.page-field'));
        });

        it('keeps the focus through a click on its text', async () => {
            await open();
            inDrawer('.field')!.focus();

            await userEvent.click(inDrawer('.text')!);

            expect(document.activeElement).toBe(drawer());
        });

        it('lets the edited field blur before it closes', async () => {
            await open();
            inDrawer('.field')!.focus();
            host.blurred.mockImplementation(() => expect(drawer()).not.toBeNull());

            host.isOpen.set(false);
            await settle();

            expect(host.blurred).toHaveBeenCalledTimes(1);
        });
    });

    describe('on a phone', () => {
        const isPageLocked = (): boolean =>
            document.documentElement.classList.contains('cdk-global-scrollblock');

        beforeEach(async () => {
            await page.viewport(375, 800);
            // The page has to scroll for the lock to have an effect.
            (fixture.nativeElement as HTMLElement).style.height = '3000px';
        });

        async function resize(width: number): Promise<void> {
            await page.viewport(width, 800);
            await settle();
        }

        it('covers the screen whatever its width and is modal', async () => {
            await open(h => h.width.set('200px'));

            const box = drawer()!.getBoundingClientRect();
            expect([box.left, box.top, box.width, box.height]).toEqual([0, 0, 375, 800]);
            expect(drawer()!.getAttribute('aria-modal')).toBe('true');
        });

        it('has a close button large enough for a finger', async () => {
            await open();
            expect(smallTargets(drawer()!, 44, '.ui-drawer__close')).toEqual([]);
        });

        it('keeps Tab inside', async () => {
            await open();
            for (let i = 0; i < 6; i++) {
                await userEvent.tab();
                expect(drawer()!.contains(document.activeElement)).toBe(true);
            }
        });

        it('locks the page until it closes', async () => {
            await open();
            expect(isPageLocked()).toBe(true);

            host.isOpen.set(false);
            await settle();

            expect(isPageLocked()).toBe(false);
        });

        it('closes on Escape wherever the focus is', async () => {
            await open();

            onPage('.page-field').dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
            );
            await settle();

            expect(drawer()).toBeNull();
        });

        it('stays open with what was typed when the window changes size', async () => {
            await open();
            await userEvent.fill(inDrawer('.field')!, 'draft');

            await resize(1280);
            expect(inDrawer<HTMLInputElement>('.field')!.value).toBe('draft');
            expect(drawer()!.hasAttribute('aria-modal')).toBe(false);
            expect(isPageLocked()).toBe(false);
            onPage('.page-field').focus();
            await settle();
            expect(document.activeElement).toBe(onPage('.page-field'));

            await resize(375);
            expect(inDrawer<HTMLInputElement>('.field')!.value).toBe('draft');
            expect(drawer()!.getAttribute('aria-modal')).toBe('true');
            expect(isPageLocked()).toBe(true);
            expect(drawer()!.contains(document.activeElement)).toBe(true);
            expect(host.closed).not.toHaveBeenCalled();
        });
    });

    describe.each([
        ['a desktop', 1280],
        ['a phone', 375]
    ])('two drawers on %s', (_, width) => {
        let pair: ComponentFixture<TwoDrawersComponent>;

        beforeEach(async () => {
            await page.viewport(width, 800);
            pair = TestBed.createComponent(TwoDrawersComponent);
            await pair.whenStable();
        });

        afterEach(() => pair.destroy());

        const button = (selector: string): HTMLElement =>
            (pair.nativeElement as HTMLElement).querySelector<HTMLElement>(selector)!;

        async function press(target: HTMLElement): Promise<void> {
            target.focus();
            target.click();
            await pair.whenStable();
        }

        it('opens the second in place of the first', async () => {
            await press(button('.opener'));
            await press(inDrawer('.next')!);

            expect(document.querySelectorAll('.ui-drawer')).toHaveLength(1);
            expect(inDrawer('.ui-drawer__title')!.textContent).toBe('Second');
            expect(pair.componentInstance.isFirst()).toBe(false);
            expect(pair.componentInstance.firstClosed).toHaveBeenCalledTimes(1);
            expect(document.activeElement).toBe(drawer());
        });

        it('gives the focus back to what opened the first', async () => {
            await press(button('.opener'));
            await press(inDrawer('.next')!);

            await userEvent.keyboard('{Escape}');
            await pair.whenStable();

            expect(drawer()).toBeNull();
            expect(pair.componentInstance.secondClosed).toHaveBeenCalledTimes(1);
            expect(document.activeElement).toBe(button('.opener'));
        });

        it('opens the first again after both were open', async () => {
            await press(button('.opener'));
            await press(inDrawer('.next')!);
            await press(button('.opener'));

            expect(document.querySelectorAll('.ui-drawer')).toHaveLength(1);
            expect(inDrawer('.ui-drawer__title')!.textContent).toBe('First');
            expect(pair.componentInstance.secondClosed).toHaveBeenCalledTimes(1);
        });
    });

    it('gives the focus back to the button of the page that opened the second', async () => {
        const pair = TestBed.createComponent(TwoDrawersComponent);
        await pair.whenStable();
        const [first, second] = (pair.nativeElement as HTMLElement).querySelectorAll('button');
        for (const button of [first, second]) {
            button.focus();
            button.click();
            await pair.whenStable();
        }

        await userEvent.keyboard('{Escape}');
        await pair.whenStable();

        expect(document.activeElement).toBe(second);
        pair.destroy();
    });
});
