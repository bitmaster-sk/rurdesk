import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { MobileMenuStore } from './mobile-menu.store';

@Component({ selector: 'app-page-stub', template: '', standalone: true })
class PageStub {}

describe('MobileMenuStore', () => {
    let store: MobileMenuStore;
    let router: Router;

    beforeEach(async () => {
        await page.viewport(390, 844);
        TestBed.configureTestingModule({
            providers: [
                provideRouter([
                    { path: 'denied', component: PageStub, canActivate: [() => false] },
                    { path: '**', component: PageStub }
                ])
            ]
        });
        router = TestBed.inject(Router);
        await router.navigateByUrl('/a');
        store = TestBed.inject(MobileMenuStore);
    });

    afterEach(() => page.viewport(1280, 800));

    it('starts closed, opens and closes', () => {
        expect(store.isOpen()).toBe(false);

        store.open();
        expect(store.isOpen()).toBe(true);

        store.close();
        expect(store.isOpen()).toBe(false);
    });

    it.each([
        ['another page', '/b'],
        ['the page that is open', '/a'],
        ['a page that refuses', '/denied']
    ])('closes on the way to %s', async (_, url) => {
        store.open();

        await router.navigateByUrl(url);

        expect(store.isOpen()).toBe(false);
    });

    /** Resizes the window and waits until the app knows. */
    async function resize(width: number, isPhone: boolean): Promise<void> {
        await page.viewport(width, 844);
        const viewport = TestBed.inject(UiViewportService);
        await vi.waitFor(() => expect(viewport.isPhone()).toBe(isPhone));
        TestBed.tick();
    }

    it('closes when the screen grows past a phone and stays closed on the way back', async () => {
        store.open();
        TestBed.tick();

        await resize(1024, false);
        expect(store.isOpen()).toBe(false);

        await resize(390, true);
        expect(store.isOpen()).toBe(false);
    });

    it('does not open beyond a phone, not even later', async () => {
        await resize(769, false);
        store.open();
        expect(store.isOpen()).toBe(false);

        await resize(390, true);
        expect(store.isOpen()).toBe(false);
    });
});
