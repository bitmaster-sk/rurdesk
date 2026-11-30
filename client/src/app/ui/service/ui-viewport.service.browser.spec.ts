import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { UiViewportService } from './ui-viewport.service';

const range = (viewport: UiViewportService): string =>
    viewport.isPhone() ? 'phone' : viewport.isTablet() ? 'tablet' : 'desktop';

describe('UiViewportService', () => {
    afterEach(async () => {
        vi.restoreAllMocks();
        await page.viewport(414, 896);
    });

    it.each([
        [390, 'phone'],
        [768, 'phone'],
        [769, 'tablet'],
        [1024, 'tablet'],
        [1025, 'desktop']
    ])('takes a width of %i px for a %s', async (width, expected) => {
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

    it('is a desktop where the width cannot be asked for', () => {
        vi.stubGlobal('matchMedia', undefined);
        try {
            expect(range(TestBed.inject(UiViewportService))).toBe('desktop');
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
