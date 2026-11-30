import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { SideMenuStore } from './side-menu.store';

const KEY = 'sideMenuCollapsed';
const TABLET_KEY = 'sideMenuCollapsedTablet';

/** A fresh store reads the saved state like a reload of the app. */
function load(): SideMenuStore {
    TestBed.resetTestingModule();
    return TestBed.inject(SideMenuStore);
}

function denyStorage(): void {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('denied');
    });
}

describe('SideMenuStore', () => {
    afterEach(async () => {
        vi.restoreAllMocks();
        localStorage.removeItem(KEY);
        localStorage.removeItem(TABLET_KEY);
        await page.viewport(414, 896);
    });

    describe('on a desktop', () => {
        beforeEach(() => page.viewport(1280, 800));

        it('starts with the full menu', () => {
            expect(load().isCollapsed()).toBe(false);
        });

        it('keeps the rail after a reload and the full menu once it is opened again', () => {
            load().toggle();

            const reloaded = load();
            expect(reloaded.isCollapsed()).toBe(true);

            reloaded.toggle();
            expect(load().isCollapsed()).toBe(false);
        });

        it('still folds the menu when the browser refuses storage', () => {
            denyStorage();
            const store = load();
            expect(store.isCollapsed()).toBe(false);

            store.toggle();

            expect(store.isCollapsed()).toBe(true);
        });
    });

    describe('on a tablet', () => {
        beforeEach(() => page.viewport(820, 1180));

        it('starts with the rail', () => {
            expect(load().isCollapsed()).toBe(true);
        });

        it('keeps the full menu after a reload without changing the desktop', () => {
            load().toggle();

            expect(load().isCollapsed()).toBe(false);
            expect(localStorage.getItem(KEY)).toBeNull();
        });

        it('still unfolds the menu when the browser refuses storage', () => {
            denyStorage();
            const store = load();
            expect(store.isCollapsed()).toBe(true);

            store.toggle();

            expect(store.isCollapsed()).toBe(false);
        });
    });

    describe('on a phone', () => {
        beforeEach(() => page.viewport(390, 844));

        it('has no rail, whatever the desktop remembers', () => {
            localStorage.setItem(KEY, '1');

            expect(load().isCollapsed()).toBe(false);
        });

        it('does not toggle', () => {
            const store = load();

            store.toggle();

            expect(store.isCollapsed()).toBe(false);
            expect(localStorage.getItem(KEY)).toBeNull();
            expect(localStorage.getItem(TABLET_KEY)).toBeNull();
        });
    });

    it('switches between the desktop and tablet choice as a device is turned', async () => {
        await page.viewport(1280, 800);
        const store = load();
        expect(store.isCollapsed()).toBe(false);

        await page.viewport(1024, 768);
        await vi.waitFor(() => expect(store.isCollapsed()).toBe(true));

        await page.viewport(1280, 800);
        await vi.waitFor(() => expect(store.isCollapsed()).toBe(false));
    });
});
