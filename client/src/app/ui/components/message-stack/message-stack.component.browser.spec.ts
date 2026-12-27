import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import en from 'src/assets/i18n/en.json';
import { overflowing } from 'src/testing/layout';
import { applyTouchStyles, smallTargets } from 'src/testing/touch';
import { UiMessageStack } from '../../entity/ui-message-stack.entity';
import { UiToastService } from '../../service/ui-toast.service';
import { UiModule } from '../../ui.module';
// The stack is styled globally.
import 'src/styles.scss';

const KEY = 'uiMessagesDismissed';

@Component({
    standalone: false,
    template: `
        <button class="page">page</button>
        @if (isRendered()) {
            <ui-message-stack [items]="items()" storageKey="test" label="Exceptions" />
        }
    `
})
class HostComponent {
    public readonly items = signal<UiMessageStack[]>([]);
    public readonly isRendered = signal(true);
}

const message = (id: string, severity: UiMessageStack['severity'] = 'warn'): UiMessageStack => ({
    id,
    severity,
    title: `Title ${id}`,
    text: `Text ${id}`
});

describe('UiMessageStackComponent', () => {
    let fixture: ComponentFixture<HostComponent>;

    beforeEach(async () => {
        localStorage.removeItem(KEY);
        await page.viewport(1280, 800);
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [UiModule, TranslateModule.forRoot()],
            providers: [provideRouter([])]
        }).compileComponents();
    });

    afterEach(async () => {
        vi.useRealTimers();
        const toast = TestBed.inject(UiToastService);
        toast.toasts().forEach(item => toast.dismiss(item.id));
        localStorage.removeItem(KEY);
        await page.viewport(1280, 800);
    });

    function setup(...items: UiMessageStack[]): void {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.items.set(items);
        fixture.detectChanges();
    }

    const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
    const stack = (): HTMLElement | null => root().querySelector('.ui-message-stack');
    const titles = (): string[] =>
        [...root().querySelectorAll('.ui-message-stack__title')].map(title =>
            title.textContent.trim()
        );
    const more = (): HTMLButtonElement | null => root().querySelector('.ui-message-stack__more');
    const dismissButtons = (): HTMLButtonElement[] => [
        ...root().querySelectorAll<HTMLButtonElement>('.ui-message-stack__dismiss')
    ];
    const background = (): string => getComputedStyle(stack()!).backgroundColor;

    function dismiss(index: number): void {
        dismissButtons()[index].click();
        fixture.detectChanges();
    }

    function undo(): void {
        const toast = TestBed.inject(UiToastService);
        toast.runAction(toast.toasts().at(-1)!.id);
        fixture.detectChanges();
    }

    describe('showing', () => {
        it('renders nothing without messages', () => {
            setup();
            expect(stack()).toBeNull();
        });

        it('shows two messages without the toggle, in a named region', () => {
            setup(message('a'), message('b'));

            expect(titles()).toEqual(['Title a', 'Title b']);
            expect(more()).toBeNull();
            expect(stack()!.getAttribute('role')).toBe('region');
            expect(stack()!.getAttribute('aria-label')).toBe('Exceptions');
        });

        it('leaves the severity icon to ui-message, without announcing the row', () => {
            setup(message('a', 'danger'), { ...message('b'), icon: 'x' });
            const [first, second] = stack()!.querySelectorAll('ui-message');

            expect(first.classList).toContain('ui-message--danger');
            expect(first.hasAttribute('role')).toBe(false);
            expect(second.querySelector('.icon-tabler-x, .tabler-icon-x')).not.toBeNull();
        });

        it('separates the title from the text', () => {
            setup(message('a'));
            const body = stack()!.querySelector<HTMLElement>('.ui-message__body')!;
            expect(body.innerText).toBe('Title a Text a');
        });

        it('hides the third message behind "1 more" and shows it on demand', () => {
            setup(message('a'), message('b'), message('c'));
            expect(titles()).toEqual(['Title a', 'Title b']);
            expect(more()!.textContent.trim()).toBe('1 more');
            expect(more()!.getAttribute('aria-expanded')).toBe('false');

            more()!.click();
            fixture.detectChanges();

            expect(titles()).toEqual(['Title a', 'Title b', 'Title c']);
            expect(more()!.textContent.trim()).toBe('Show less');
            expect(more()!.getAttribute('aria-expanded')).toBe('true');

            more()!.click();
            fixture.detectChanges();
            expect(titles()).toHaveLength(2);
        });

        it('is collapsed again when it outgrows the limit anew', () => {
            setup(message('a'), message('b'), message('c'));
            more()!.click();
            fixture.componentInstance.items.set([message('a')]);
            fixture.detectChanges();

            fixture.componentInstance.items.set([message('a'), message('b'), message('c')]);
            fixture.detectChanges();

            expect(titles()).toHaveLength(2);
        });

        it('puts the most severe first and keeps the order of equals', () => {
            setup(
                message('i', 'info'),
                message('w1'),
                message('w2'),
                message('d', 'danger'),
                message('w3')
            );
            more()!.click();
            fixture.detectChanges();

            expect(titles()).toEqual(['Title d', 'Title w1', 'Title w2', 'Title w3', 'Title i']);
        });

        it('is red or blue only when all messages are, orange otherwise', () => {
            setup(message('a', 'danger'));
            const red = background();
            fixture.componentInstance.items.set([message('a', 'info')]);
            fixture.detectChanges();
            const blue = background();
            fixture.componentInstance.items.set([message('a')]);
            fixture.detectChanges();
            const orange = background();

            expect(red).toBe('rgb(254, 242, 242)');
            expect(blue).toBe('rgb(240, 249, 255)');
            expect(orange).toBe('rgb(255, 247, 237)');

            fixture.componentInstance.items.set([message('a', 'danger'), message('b', 'info')]);
            fixture.detectChanges();
            expect(background()).toBe(orange);
        });

        it('shows markup in the texts as text', () => {
            setup({ ...message('a'), title: '<img src=x>', text: '<b>bold</b>' });

            expect(titles()).toEqual(['<img src=x>']);
            expect(stack()!.querySelector('img, .ui-message-stack__text b')).toBeNull();
        });
    });

    describe('action', () => {
        it('links with the fragment and the query parameters', () => {
            setup({
                ...message('a'),
                action: {
                    label: 'Review',
                    link: '/agents/automations',
                    fragment: 'A6',
                    queryParams: { tab: 'history' }
                }
            });

            const link = stack()!.querySelector('a')!;
            expect(link.textContent.trim()).toBe('Review');
            expect(link.getAttribute('href')).toBe('/agents/automations?tab=history#A6');
        });

        it('runs a command', () => {
            const run = vi.fn();
            setup({ ...message('a'), action: { label: 'Retry', run } });

            const button = [...stack()!.querySelectorAll('button')].find(
                item => item.textContent.trim() === 'Retry'
            )!;
            button.click();

            expect(run).toHaveBeenCalledTimes(1);
        });
    });

    describe('dismissing', () => {
        it('hides the message, moves the next one up and offers Undo for 10 seconds', () => {
            setup(message('a'), message('b'), message('c'));

            dismiss(0);

            expect(titles()).toEqual(['Title b', 'Title c']);
            expect(more()).toBeNull();
            const toast = TestBed.inject(UiToastService).toasts().at(-1)!;
            expect(toast.detail).toBe('Dismissed until tomorrow');
            expect(toast.action!.label).toBe('Undo');
            expect(toast.life).toBe(10_000);
        });

        it('names the message on its dismiss button', () => {
            setup(message('a'));
            expect(dismissButtons()[0].getAttribute('aria-label')).toContain('Title a');
        });

        it('puts the message back in its place on Undo', () => {
            setup(message('a'), message('b'));
            dismiss(0);

            undo();

            expect(titles()).toEqual(['Title a', 'Title b']);
        });

        it('undoes also after the stack is gone', () => {
            setup(message('a'));
            dismiss(0);
            fixture.componentInstance.isRendered.set(false);
            fixture.detectChanges();

            undo();
            fixture.componentInstance.isRendered.set(true);
            fixture.detectChanges();

            expect(titles()).toEqual(['Title a']);
        });

        it('shows the message again with the first change of the next day', () => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(new Date(2026, 5, 10, 15, 0));
            setup(message('a'));
            dismiss(0);
            expect(stack()).toBeNull();

            vi.setSystemTime(new Date(2026, 5, 11, 8, 0));
            fixture.componentInstance.items.set([message('a')]);
            fixture.detectChanges();

            expect(titles()).toEqual(['Title a']);
        });

        it('moves the focus to the message that took the place, else to the previous one', async () => {
            setup(message('a'), message('b'), message('c'));
            dismiss(1);
            await fixture.whenStable();
            expect(titles()).toEqual(['Title a', 'Title c']);
            expect(document.activeElement).toBe(dismissButtons()[1]);

            dismiss(1);
            await fixture.whenStable();
            expect(document.activeElement).toBe(dismissButtons()[0]);
        });
    });

    it('fits a phone with the action under the text and large touch targets', async () => {
        await page.viewport(375, 800);
        setup({
            ...message('a'),
            text: 'A long explanation of what happened '.repeat(4),
            action: { label: 'Open runners', link: '/' }
        });
        const undoTouch = applyTouchStyles();
        try {
            const text = stack()!.querySelector('.ui-message__body')!.getBoundingClientRect();
            const action = stack()!
                .querySelector('.ui-message-stack__action')!
                .getBoundingClientRect();

            expect(overflowing(stack()!)).toEqual([]);
            expect(action.top).toBeGreaterThanOrEqual(text.bottom);
            expect(smallTargets(stack()!, 44, '.ui-message-stack__dismiss')).toEqual([]);
        } finally {
            undoTouch();
        }
    });
});
