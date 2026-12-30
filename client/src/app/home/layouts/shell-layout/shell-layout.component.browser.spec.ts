import { Component, input, output, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, RouterLink, RouterOutlet, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { NotificationStore } from 'src/app/notification/store/notification.store';
import { UiToastService } from 'src/app/ui/service/ui-toast.service';
import { UiToastModule } from 'src/app/ui/ui-toast.module';
import { applyPrintStyles } from 'src/testing/media';
import { applyTouchQueries } from 'src/testing/touch';
import { TablerIconStub } from 'src/testing/stubs';
import { MobileBottomBarComponent } from '../../components/mobile-bottom-bar/mobile-bottom-bar.component';
import { ProjectContextStore } from '../../store/project-context.store';
import { UnreadBadgeStore } from '../../store/unread-badge.store';
import { ShellLayoutComponent } from './shell-layout.component';
// The shell lays out with Tailwind utilities; the toast is styled globally.
import 'src/styles.scss';
import 'src/tailwind.css';

// A page with its header on top and a composer at the bottom, as in a conversation.
@Component({
    selector: 'app-page-stub',
    template: `
        <div data-testid="page" class="flex flex-col h-full">
            <div data-testid="page-header" style="height: 3.25rem">header</div>
            <div class="grow"></div>
            <div data-testid="composer" style="height: 12rem">composer</div>
        </div>
    `,
    standalone: true
})
class PageStub {}

@Component({ selector: 'app-license-banner', template: '', standalone: false })
class LicenseBannerStub {}

@Component({
    selector: 'app-side-menu',
    template: '<nav data-testid="side-menu" style="width: 12rem; height: 100%"></nav>',
    standalone: false
})
class SideMenuStub {
    public readonly dismissed = output<void>();
}

@Component({
    selector: 'app-mobile-top-bar',
    template: '<div data-testid="mobile-top-bar" style="height: 48px">{{ titleKey() }}</div>',
    standalone: false
})
class MobileTopBarStub {
    public readonly titleKey = input('');
}

@Component({
    standalone: false,
    template: `
        <app-shell-layout />
        <ui-toast />
    `
})
class HostComponent {}

describe('ShellLayoutComponent', () => {
    const load = vi.fn();
    let fixture: ComponentFixture<HostComponent>;

    afterEach(() => page.viewport(1280, 800));

    async function render(url: string): Promise<HTMLElement> {
        await TestBed.configureTestingModule({
            declarations: [
                HostComponent,
                ShellLayoutComponent,
                LicenseBannerStub,
                SideMenuStub,
                MobileTopBarStub,
                MobileBottomBarComponent
            ],
            imports: [
                RouterOutlet,
                RouterLink,
                UiToastModule,
                TranslateModule.forRoot(),
                TablerIconStub
            ],
            providers: [
                provideRouter([{ path: '**', component: PageStub }]),
                { provide: ProjectContextStore, useValue: { load, idProject: signal(1) } },
                {
                    provide: UnreadBadgeStore,
                    useValue: { messages: signal(''), agentChat: signal('') }
                },
                { provide: NotificationStore, useValue: { unreadCount: signal(0) } }
            ]
        }).compileComponents();
        fixture = TestBed.createComponent(HostComponent);
        fixture.autoDetectChanges();
        await TestBed.inject(Router).navigateByUrl(url);
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    const part = (element: HTMLElement, id: string): DOMRect =>
        element.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
    const bottomBar = (element: HTMLElement): Element | null =>
        element.querySelector('app-mobile-bottom-bar');

    it('puts the side menu beside the page with no bar above them', async () => {
        const element = await render('/table');

        const shell = element.querySelector('app-shell-layout')!.getBoundingClientRect();
        const menu = part(element, 'side-menu');
        const content = part(element, 'page');
        expect(load).toHaveBeenCalled();
        expect(menu.top).toBe(shell.top);
        expect(content.top).toBe(shell.top);
        expect(content.left).toBeGreaterThanOrEqual(menu.right);
    });

    it.each([
        ['a mouse', false],
        ['touch', true]
    ])('has no bars at 769 px with %s', async (_, isTouch) => {
        const restore = isTouch ? applyTouchQueries() : (): void => undefined;
        try {
            await page.viewport(769, 1024);
            const element = await render('/message/list');

            expect(element.querySelector('app-mobile-top-bar')).toBeNull();
            expect(bottomBar(element)).toBeNull();
        } finally {
            restore();
        }
    });

    it.each([
        [1280, 800],
        [390, 844]
    ])('prints only the page, whole, from a window of %s × %s', async (width, height) => {
        await page.viewport(width, height);
        const element = await render('/table');
        TestBed.inject(UiToastService).show({ severity: 'info', detail: 'Saved' });
        await fixture.whenStable();
        const pageElement = element.querySelector<HTMLElement>('app-page-stub')!;
        pageElement.style.cssText = 'display: block; height: 3000px';

        const restore = applyPrintStyles();
        try {
            for (const selector of [
                'app-side-menu',
                'app-license-banner',
                'app-mobile-top-bar',
                'app-mobile-bottom-bar',
                'ui-toast'
            ]) {
                expect(element.querySelector(selector)?.checkVisibility() ?? false).toBe(false);
            }
            for (
                let parent = pageElement.parentElement!;
                parent !== document.documentElement;
                parent = parent.parentElement!
            ) {
                expect(getComputedStyle(parent).overflow).toBe('visible');
                expect(parent.offsetHeight).toBeGreaterThanOrEqual(3000);
            }
        } finally {
            restore();
        }
    });

    describe('on a phone', () => {
        beforeEach(() => page.viewport(390, 844));

        it('puts the page between the top bar and the bottom bar', async () => {
            const element = await render('/project/1/wiki/project/intro');

            const bar = part(element, 'mobile-top-bar');
            const tabs = bottomBar(element)!.getBoundingClientRect();
            const content = part(element, 'page');
            expect([bar.top, bar.height]).toEqual([0, 48]);
            expect([tabs.left, tabs.width, tabs.bottom]).toEqual([0, 390, 844]);
            expect(content.top).toBe(bar.bottom);
            expect(content.bottom).toBe(tabs.top);
            expect(element.textContent).toContain('HOME.WIKI');
            expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(844);
        });

        it.each(['/message/3/1/view', '/agent-chat/7', '/message/list'])(
            'keeps the bottom bar on %s',
            async url => {
                const element = await render(url);

                expect(bottomBar(element)!.getBoundingClientRect().bottom).toBe(844);
                expect(part(element, 'page').bottom).toBe(
                    bottomBar(element)!.getBoundingClientRect().top
                );
            }
        );

        it.each(['/message/3/1/view', '/agent-chat/7'])(
            'leaves the top of the screen to the header of %s',
            async url => {
                const element = await render(url);

                expect(element.querySelector('app-mobile-top-bar')).toBeNull();
                expect(part(element, 'page').top).toBe(0);
            }
        );

        it.each(['/message/list', '/agent-chat', '/agent-chat?new=1'])(
            'keeps the top bar on %s',
            async url => {
                const element = await render(url);

                expect(part(element, 'page').top).toBe(part(element, 'mobile-top-bar').bottom);
            }
        );

        it('brings the top bar back with the list, and keeps the page', async () => {
            const element = await render('/agent-chat/7');

            await TestBed.inject(Router).navigateByUrl('/agent-chat');
            await fixture.whenStable();

            expect(part(element, 'mobile-top-bar').top).toBe(0);
        });

        it('keeps the page as the bars come and go', async () => {
            const element = await render('/message/3/1/view');
            const before = element.querySelector('[data-testid="page"]');

            await page.viewport(1280, 800);
            await vi.waitFor(() => expect(element.querySelector('app-mobile-top-bar')).toBeNull());

            expect(element.querySelector('[data-testid="page"]')).toBe(before);
        });

        async function toast(): Promise<DOMRect> {
            TestBed.inject(UiToastService).show({
                severity: 'success',
                detail: 'Saved',
                life: 60000
            });
            await fixture.whenStable();
            return vi.waitFor(() => {
                const element = document.querySelector('.ui-toast')!;
                expect(element.getAnimations()).toEqual([]);
                return element.getBoundingClientRect();
            });
        }

        it('keeps a toast off the bottom bar', async () => {
            const element = await render('/project/1/view');

            const box = await toast();

            expect(box.bottom).toBeLessThanOrEqual(bottomBar(element)!.getBoundingClientRect().top);
            expect(box.top).toBeGreaterThan(422);
            expect(box.left).toBeGreaterThanOrEqual(0);
            expect(box.right).toBeLessThanOrEqual(390);
        });

        it.each(['/agent-chat/7', '/agent-chat?new=1'])(
            'keeps a toast off the composer and the header of %s',
            async url => {
                const element = await render(url);

                const box = await toast();

                expect(box.top).toBeGreaterThanOrEqual(part(element, 'page-header').bottom);
                expect(box.bottom).toBeLessThanOrEqual(part(element, 'composer').top);
            }
        );
    });
});
