import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { TranslateModule } from '@ngx-translate/core';
import { page, userEvent } from 'vitest/browser';
import { applyReducedMotionStyles } from 'src/testing/media';
import { dragSheet, releaseSheet, settledSheet, sheetBackdrop, sheetPane } from 'src/testing/sheet';
import { UiModule } from '../ui.module';
// The sheet and the calendar are styled globally; flatpickr's own CSS comes from angular.json.
import 'flatpickr/dist/flatpickr.css';
import 'src/styles.scss';

@Component({
    standalone: false,
    template: `
        <input class="popup" uiDatepicker [formControl]="date" />
        <input class="inline" uiDatepicker inline [formControl]="inlineDate" />
    `
})
class HostComponent {
    public readonly date = new FormControl<Date | null>(new Date(2026, 11, 2));
    public readonly inlineDate = new FormControl<Date | null>(null);
}

interface Flatpickr {
    isOpen: boolean;
    calendarContainer: HTMLElement;
}
const flatpickrOf = (input: HTMLInputElement): Flatpickr | undefined =>
    (input as unknown as { _flatpickr?: Flatpickr })._flatpickr;

describe('uiDatepicker as a bottom sheet', () => {
    beforeEach(async () => {
        await page.viewport(390, 844);
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [UiModule, ReactiveFormsModule, TranslateModule.forRoot()],
            providers: [provideNoopAnimations()]
        }).compileComponents();
    });

    afterEach(() => page.viewport(1280, 800));

    async function setup() {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.autoDetectChanges();
        const el = fixture.nativeElement as HTMLElement;
        const input = el.querySelector<HTMLInputElement>('input.popup')!;
        const inline = el.querySelector<HTMLInputElement>('input.inline')!;
        await vi.waitFor(() => expect(flatpickrOf(input) && flatpickrOf(inline)).toBeTruthy());
        return { fixture, host: fixture.componentInstance, input, inline };
    }

    async function open(input: HTMLInputElement): Promise<HTMLElement> {
        await userEvent.click(input);
        await settledSheet();
        return flatpickrOf(input)!.calendarContainer;
    }

    const day = (calendar: HTMLElement, n: number): HTMLElement =>
        [
            ...calendar.querySelectorAll<HTMLElement>(
                '.flatpickr-day:not(.prevMonthDay):not(.nextMonthDay)'
            )
        ].find(d => d.textContent === String(n))!;

    it('opens the calendar across the width at the bottom with finger-sized days', async () => {
        const { input } = await setup();

        const calendar = await open(input);
        const box = sheetPane()!.getBoundingClientRect();

        expect(sheetPane()!.contains(calendar)).toBe(true);
        expect([box.left, box.width, box.bottom]).toEqual([0, 390, 844]);
        expect(calendar.getBoundingClientRect().width).toBe(390);
        expect(document.documentElement.scrollWidth).toBe(390);
        const cell = day(calendar, 15).getBoundingClientRect();
        expect(cell.height).toBeGreaterThanOrEqual(44);
        expect(cell.width).toBeGreaterThanOrEqual(44);
        for (const button of calendar.querySelectorAll('.ui-datepicker-footer__btn')) {
            expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
            expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
        }
    });

    it('picks a date, closes and gives the focus back', async () => {
        const { host, input } = await setup();
        const calendar = await open(input);

        await userEvent.click(day(calendar, 15));

        expect(host.date.value).toEqual(new Date(2026, 11, 15));
        await vi.waitFor(() => expect(sheetPane()).toBeNull());
        expect(sheetBackdrop()).toBeNull();
        expect(document.activeElement).toBe(input);
        expect(flatpickrOf(input)!.isOpen).toBe(false);
    });

    it('closes on a tap beside it, keeps the value and gives the focus back', async () => {
        const { host, input } = await setup();
        await open(input);

        await userEvent.click(sheetBackdrop()!, { position: { x: 100, y: 50 } });

        expect(sheetPane()).toBeNull();
        expect(flatpickrOf(input)!.isOpen).toBe(false);
        expect(host.date.value).toEqual(new Date(2026, 11, 2));
        expect(document.activeElement).toBe(input);
    });

    it('closes on Escape and gives the focus back', async () => {
        const { input } = await setup();
        await open(input);

        await userEvent.keyboard('{Escape}');

        expect(sheetPane()).toBeNull();
        expect(flatpickrOf(input)!.isOpen).toBe(false);
        expect(document.activeElement).toBe(input);
    });

    it('closes when dragged down, not on a short drag', async () => {
        const { input } = await setup();
        await open(input);

        dragSheet(40);
        releaseSheet();
        expect(sheetPane()).not.toBeNull();

        dragSheet(120);
        releaseSheet();
        expect(sheetPane()).toBeNull();
        expect(flatpickrOf(input)!.isOpen).toBe(false);
        expect(document.activeElement).toBe(input);
    });

    it('opens again after it was closed', async () => {
        const { input } = await setup();
        await open(input);
        await userEvent.keyboard('{Escape}');

        input.blur();
        const calendar = await open(input);

        expect(sheetPane()!.contains(calendar)).toBe(true);
    });

    it('leaves an inline calendar in place', async () => {
        const { inline } = await setup();

        expect(sheetPane()).toBeNull();
        expect(flatpickrOf(inline)!.calendarContainer.closest('.ui-sheet-pane')).toBeNull();
    });

    it('does not animate for people who reduce motion', async () => {
        const { input } = await setup();
        await userEvent.click(input);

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
        const { input } = await setup();
        await userEvent.click(input);
        expect(flatpickrOf(input)!.isOpen).toBe(true);

        await page.viewport(to, 844);

        await vi.waitFor(() => expect(flatpickrOf(input)!.isOpen).toBe(false));
        expect(sheetPane()).toBeNull();
        expect(sheetBackdrop()).toBeNull();
    });

    it('stays beside the field above 768 px', async () => {
        await page.viewport(1280, 800);
        const { input } = await setup();
        await userEvent.click(input);

        expect(flatpickrOf(input)!.isOpen).toBe(true);
        expect(sheetPane()).toBeNull();
        expect(flatpickrOf(input)!.calendarContainer.parentElement).toBe(document.body);
    });
});
