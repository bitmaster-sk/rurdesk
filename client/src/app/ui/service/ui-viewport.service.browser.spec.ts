import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { applyTouchQueries } from 'src/testing/touch';
import { UiViewportService } from './ui-viewport.service';

const range = (viewport: UiViewportService): string =>
    viewport.isPhone() ? 'phone' : viewport.isTablet() ? 'tablet' : 'desktop';

describe('UiViewportService', () => {
    afterEach(async () => {
        vi.restoreAllMocks();
        await page.viewport(1280, 800);
    });

    // A notebook gets this narrow by browser zoom, system scaling or a smaller window.
    it.each([
        [390, 'phone'],
        [768, 'phone'],
        [769, 'desktop'],
        [1024, 'desktop'],
        [1280, 'desktop']
    ])('takes %i px with a mouse for a %s', async (width, expected) => {
        await page.viewport(width, 800);

        expect(range(TestBed.inject(UiViewportService))).toBe(expected);
    });

    it('stays a desktop as a window with a mouse gets narrower', async () => {
        await page.viewport(1280, 800);
        const viewport = TestBed.inject(UiViewportService);

        await page.viewport(820, 800);
        await vi.waitFor(() => expect(window.innerWidth).toBe(820));

        expect(range(viewport)).toBe('desktop');
    });

    describe('on a touch screen', () => {
        let restore: () => void;

        beforeEach(() => {
            restore = applyTouchQueries();
        });

        afterEach(() => restore());

        it.each([
            [390, 'phone'],
            [768, 'phone'],
            [769, 'tablet'],
            [1032, 'tablet'],
            [1199, 'tablet'],
            [1200, 'desktop']
        ])('takes %i px for a %s', async (width, expected) => {
            await page.viewport(width, 800);

            expect(range(TestBed.inject(UiViewportService))).toBe(expected);
        });

        it('follows the width while the app runs', async () => {
            await page.viewport(1280, 800);
            const viewport = TestBed.inject(UiViewportService);

            await page.viewport(820, 1180);
            await vi.waitFor(() => expect(range(viewport)).toBe('tablet'));

            await page.viewport(390, 844);
            await vi.waitFor(() => expect(range(viewport)).toBe('phone'));

            await page.viewport(1280, 800);
            await vi.waitFor(() => expect(range(viewport)).toBe('desktop'));
        });
    });

    it('is a desktop where the width cannot be asked for', () => {
        vi.stubGlobal('matchMedia', undefined);
        try {
            expect(range(TestBed.inject(UiViewportService))).toBe('desktop');
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
