import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { TranslateModule } from '@ngx-translate/core';
import { page, userEvent } from 'vitest/browser';
import { dragSheet, releaseSheet, settledSheet, sheetBackdrop, sheetPane } from 'src/testing/sheet';
import { UiModule } from '../../ui.module';
// The sheet is styled globally.
import 'src/styles.scss';

interface Opt {
    label: string;
    value: string;
}

const OPTIONS: Opt[] = Array.from({ length: 30 }, (_, i) => ({
    label: `Option ${i + 1}`,
    value: `o${i + 1}`
}));

@Component({
    standalone: false,
    template: `
        <ui-select
            [options]="options"
            optionLabel="label"
            optionValue="value"
            [filter]="true"
            [formControl]="single"
        />
        <ui-multiselect
            [options]="options"
            optionLabel="label"
            optionValue="value"
            [formControl]="many"
        />
        <button class="opener" (click)="pop.toggle($event)">filter</button>
        <ui-popover #pop (closed)="popoverClosed.set(popoverClosed() + 1)">
            <ui-select
                class="nested"
                [options]="options"
                optionLabel="label"
                optionValue="value"
                [formControl]="nested"
            />
        </ui-popover>
    `
})
class HostComponent {
    public readonly options = OPTIONS;
    public readonly single = new FormControl<string | null>('o20');
    public readonly many = new FormControl<string[]>([]);
    public readonly nested = new FormControl<string | null>(null);
    public readonly popoverClosed = signal(0);
}

describe('ui-select and ui-multiselect as a bottom sheet', () => {
    beforeEach(async () => {
        await page.viewport(390, 844);
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [UiModule, ReactiveFormsModule, TranslateModule.forRoot()],
            providers: [provideNoopAnimations()]
        }).compileComponents();
    });

    afterEach(() => page.viewport(1280, 800));

    function setup() {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.autoDetectChanges();
        const el = fixture.nativeElement as HTMLElement;
        const triggers = el.querySelectorAll<HTMLElement>(':scope > ui-select .ui-select-trigger');
        return {
            fixture,
            host: fixture.componentInstance,
            select: triggers[0],
            multi: el.querySelector<HTMLElement>('ui-multiselect .ui-select-trigger')!,
            opener: el.querySelector<HTMLElement>('.opener')!
        };
    }

    const panel = (): HTMLElement | null => document.querySelector('.ui-select-panel');
    const option = (label: string): HTMLElement =>
        [...document.querySelectorAll<HTMLElement>('.ui-select-panel__option')].find(
            o => o.textContent?.trim() === label
        )!;

    it('covers the width at the bottom with finger-sized options', async () => {
        const { select } = setup();
        select.click();

        const box = await settledSheet();

        expect([box.left, box.width, box.bottom]).toEqual([0, 390, 844]);
        expect(box.height).toBeLessThanOrEqual(844 * 0.8 + 1);
        expect(document.documentElement.scrollWidth).toBe(390);
        expect(option('Option 1').getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    });

    it('shows the selected option and does not raise the keyboard by itself', async () => {
        const { select } = setup();
        select.click();
        await settledSheet();

        const list = document
            .querySelector<HTMLElement>('.ui-select-panel__list')!
            .getBoundingClientRect();
        const selected = option('Option 20').getBoundingClientRect();
        expect(selected.top).toBeGreaterThanOrEqual(list.top);
        expect(selected.bottom).toBeLessThanOrEqual(list.bottom + 1);
        expect(document.activeElement).not.toBe(document.querySelector('.ui-select-panel__filter'));
    });

    it('picks an option, closes and gives the focus back', async () => {
        const { host, select } = setup();
        select.click();
        await settledSheet();

        await userEvent.click(option('Option 3'));

        expect(host.single.value).toBe('o3');
        expect(panel()).toBeNull();
        expect(sheetBackdrop()).toBeNull();
        expect(document.activeElement).toBe(select);
    });

    it('closes on a tap beside it and gives the focus back', async () => {
        const { host, select } = setup();
        select.click();
        await settledSheet();

        await userEvent.click(sheetBackdrop()!, { position: { x: 100, y: 50 } });

        expect(panel()).toBeNull();
        expect(host.single.value).toBe('o20');
        expect(document.activeElement).toBe(select);
    });

    it('closes on Escape and gives the focus back', async () => {
        const { select } = setup();
        select.focus();
        select.click();
        await settledSheet();

        await userEvent.keyboard('{Escape}');

        expect(panel()).toBeNull();
        expect(document.activeElement).toBe(select);
    });

    it('closes when dragged down, not on a short drag', async () => {
        const { select } = setup();
        select.click();
        await settledSheet();

        dragSheet(40);
        releaseSheet();
        expect(panel()).not.toBeNull();

        dragSheet(120);
        releaseSheet();
        expect(panel()).toBeNull();
        expect(document.activeElement).toBe(select);
    });

    it('keeps a multiselect open while options are toggled', async () => {
        const { host, multi } = setup();
        multi.click();
        await settledSheet();

        await userEvent.click(option('Option 1'));
        await userEvent.click(option('Option 2'));

        expect(host.many.value).toEqual(['o1', 'o2']);
        expect(sheetPane()).not.toBeNull();

        await userEvent.click(sheetBackdrop()!, { position: { x: 100, y: 50 } });
        expect(panel()).toBeNull();
        expect(document.activeElement).toBe(multi);
    });

    describe('inside another sheet', () => {
        async function openNested() {
            const ctx = setup();
            ctx.opener.click();
            await settledSheet();
            const nested = document.querySelector<HTMLElement>('.nested .ui-select-trigger')!;
            nested.focus();
            nested.click();
            await vi.waitFor(() =>
                expect(document.querySelectorAll('.ui-sheet-pane').length).toBe(2)
            );
            return { ...ctx, nested };
        }
        const backdrops = (): HTMLElement[] => [
            ...document.querySelectorAll<HTMLElement>('.ui-sheet-backdrop')
        ];

        it('a tap beside the select closes only the select', async () => {
            const { host } = await openNested();

            await userEvent.click(backdrops()[1], { position: { x: 100, y: 50 } });

            expect(panel()).toBeNull();
            expect(document.querySelector('.ui-popover')).not.toBeNull();
            expect(host.popoverClosed()).toBe(0);
        });

        it('Escape closes only the select', async () => {
            const { host } = await openNested();

            await userEvent.keyboard('{Escape}');

            expect(panel()).toBeNull();
            expect(document.querySelector('.ui-popover')).not.toBeNull();
            expect(host.popoverClosed()).toBe(0);
        });

        it('picking an option keeps the outer sheet open', async () => {
            const { host } = await openNested();

            await userEvent.click(option('Option 2'));

            expect(host.nested.value).toBe('o2');
            expect(document.querySelector('.ui-popover')).not.toBeNull();
        });
    });

    it.each([
        ['phone to desktop', 390, 1280],
        ['desktop to phone', 1280, 390]
    ])('closes when the device turns from %s', async (_, from, to) => {
        await page.viewport(from, 844);
        const { select } = setup();
        select.click();
        expect(panel()).not.toBeNull();

        await page.viewport(to, 844);

        await vi.waitFor(() => expect(panel()).toBeNull());
        expect(sheetBackdrop()).toBeNull();
    });

    it('stays anchored under the field above 768 px', async () => {
        await page.viewport(1280, 800);
        const { select } = setup();
        select.click();

        expect(panel()).not.toBeNull();
        expect(sheetPane()).toBeNull();
        expect(sheetBackdrop()).toBeNull();
        expect(document.querySelector('.ui-sheet-grab')).toBeNull();
        const field = select.getBoundingClientRect();
        // The CDK places an anchored pane after the next render.
        await vi.waitFor(() =>
            expect(panel()!.getBoundingClientRect().top).toBeGreaterThanOrEqual(field.bottom)
        );
    });
});
