import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { page } from 'vitest/browser';
import { TablerIconComponent } from '@tabler/icons-angular';
import { applyTouchStyles } from 'src/testing/touch';
import { UiModule } from '../../ui.module';
import { UiViewportService } from '../../service/ui-viewport.service';
import 'src/styles.scss';
// Its preflight must not bring a hidden panel back or hide a shown one.
import 'src/tailwind.css';

const KEY = 'sidePanelHidden';

@Component({
    standalone: false,
    template: `
        <div
            style="display: flex; height: 600px"
            uiListDetail
            listLabel="Wiki"
            [isDetail]="isDetail()"
            [listLink]="['/wiki']"
            [listQueryParams]="{ idProject: 7 }"
        >
            <ui-side-panel title="Wiki pages" hideLabel="Hide panel">
                <button uiPanelActions type="button" class="ui-side-panel-button" data-testid="add">
                    +
                </button>
                <label uiPanelFilter class="ui-side-panel-filter"><input /></label>
                <ui-side-panel-section title="Pinned">
                    <button
                        uiSectionAction
                        type="button"
                        class="ui-side-panel-button ui-side-panel-button--small"
                        data-testid="section-add"
                    >
                        +
                    </button>
                    <ui-side-panel-item>
                        <a uiSidePanelRow href="#" icon="file-text" label="Deploy"></a>
                        <button
                            uiRowActions
                            type="button"
                            class="ui-side-panel-button ui-side-panel-button--small"
                            data-testid="row-actions"
                        >
                            ⋮
                        </button>
                    </ui-side-panel-item>
                </ui-side-panel-section>
                <a uiPanelFooter uiSidePanelRow href="#" icon="trash" label="Trash"></a>
            </ui-side-panel>
            <main style="flex: 1; min-width: 0">
                <header style="display: flex; padding: 0 14px">
                    <ui-side-panel-show label="Show panel" />
                </header>
                Content
            </main>
        </div>
    `
})
class HostComponent {
    public readonly isDetail = signal(false);
}

describe('UiListDetailDirective', () => {
    let fixture: ComponentFixture<HostComponent>;
    let element: HTMLElement;

    async function render(width: number, isDetail: boolean): Promise<void> {
        await page.viewport(width, 844);
        TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [UiModule, TablerIconComponent, TranslateModule.forRoot()],
            providers: [provideRouter([{ path: '**', children: [] }])]
        });
        fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.isDetail.set(isDetail);
        fixture.detectChanges();
        element = fixture.nativeElement as HTMLElement;
    }

    const box = (selector: string): DOMRect =>
        element.querySelector(selector)!.getBoundingClientRect();
    const isShown = (selector: string): boolean => {
        const found = element.querySelector(selector);
        return found !== null && found.getBoundingClientRect().width > 0;
    };
    const back = (): HTMLAnchorElement | null =>
        element.querySelector('[data-testid="list-detail-back"]');

    /** Resizes the window and waits until the app knows. */
    async function resize(width: number, isPhone: boolean): Promise<void> {
        await page.viewport(width, 844);
        const viewport = TestBed.inject(UiViewportService);
        await vi.waitFor(() => expect(viewport.isPhone()).toBe(isPhone));
        fixture.detectChanges();
    }

    beforeEach(() => localStorage.removeItem(KEY));

    afterEach(async () => {
        localStorage.removeItem(KEY);
        await page.viewport(1280, 800);
    });

    describe('on a phone', () => {
        it('shows the list alone, over the whole width', async () => {
            await render(390, false);

            expect(box('ui-side-panel').width).toBe(box('[uiListDetail]').width);
            expect(isShown('main')).toBe(false);
        });

        it('shows the content alone, over the whole width', async () => {
            await render(390, true);

            expect(isShown('ui-side-panel')).toBe(false);
            expect(box('main').width).toBe(box('[uiListDetail]').width);
        });

        it('links from the content back to the list with a dark icon in line with the content', async () => {
            await render(390, true);
            const probe = document.createElement('span');
            probe.style.color = 'var(--ui-surface-700)';
            element.append(probe);
            expect(back()!.textContent.trim()).toBe('');
            expect(back()!.getAttribute('aria-label')).toBe('Wiki');
            expect(getComputedStyle(back()!).color).toBe(getComputedStyle(probe).color);
            expect(box('[data-testid="list-detail-back"]').height).toBe(44);
            expect(box('[data-testid="list-detail-back"]').width).toBe(44);
            // The stroke of the chevron starts where the content does.
            const path = box('[data-testid="list-detail-back"] path');
            const main = box('main');
            expect(Math.abs(path.left - main.left - 14)).toBeLessThanOrEqual(1.5);
            expect(element.querySelector('[data-testid="side-panel-show"]')).toBeNull();

            back()!.click();

            await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/wiki?idProject=7'));
        });

        it('keeps the list when the panel was hidden on a wide screen, and the choice with it', async () => {
            localStorage.setItem(KEY, '1');
            await render(390, false);

            expect(isShown('ui-side-panel')).toBe(true);
            expect(element.querySelector('[data-testid="side-panel-hide"]')).toBeNull();

            await resize(1280, false);
            expect(isShown('ui-side-panel')).toBe(false);
            expect(localStorage.getItem(KEY)).toBe('1');
        });

        it('puts the footer and then the filter with the actions below the rows, without a title', async () => {
            await render(390, false);
            const bodyBox = box('.ui-side-panel-body');
            const footerBox = box('.ui-side-panel-footer');
            const filterBox = box('.ui-side-panel-filter');
            const addBox = box('[data-testid="add"]');

            expect(element.textContent).not.toContain('Wiki pages');
            expect(footerBox.top).toBeGreaterThanOrEqual(bodyBox.bottom);
            expect(filterBox.top).toBeGreaterThanOrEqual(footerBox.bottom);
            expect(addBox.left).toBeGreaterThanOrEqual(filterBox.right);
            expect(addBox.top + addBox.height / 2).toBeCloseTo(
                filterBox.top + filterBox.height / 2,
                0
            );
            expect(filterBox.bottom).toBeLessThanOrEqual(box('ui-side-panel').bottom);
            // Read and tabbed in the order it shows.
            const order = [
                ...element.querySelectorAll('[uiSidePanelRow], input, [data-testid="add"]')
            ];
            expect(order.map(entry => entry.textContent.trim() || entry.tagName)).toEqual([
                'Deploy',
                'Trash',
                'INPUT',
                '+'
            ]);
        });

        it('keeps what is projected when the window crosses the phone width and back', async () => {
            await render(1280, false);
            const input = element.querySelector('input')!;
            input.value = 'dep';

            await resize(390, true);
            expect(element.querySelector('input')!.value).toBe('dep');
            expect(isShown('[uiSidePanelRow]')).toBe(true);

            await resize(1280, false);
            expect(element.querySelector('input')!.value).toBe('dep');
            expect(isShown('[uiSidePanelRow]')).toBe(true);
            expect(isShown('.ui-side-panel-footer')).toBe(true);
            expect(box('.ui-side-panel-filter').bottom).toBeLessThanOrEqual(
                box('.ui-side-panel-body').top
            );
        });
    });

    const TARGETS = [
        '[uiSidePanelRow]',
        '.ui-side-panel-filter',
        '[data-testid="add"]',
        '[data-testid="section-add"]',
        '[data-testid="row-actions"]'
    ];

    it('has targets of at least 36px on a phone', async () => {
        await render(390, false);

        for (const target of TARGETS) {
            expect(box(target).height, target).toBeGreaterThanOrEqual(36);
        }
        expect(box('[data-testid="section-add"]').bottom).toBeLessThanOrEqual(
            box('[uiSidePanelRow]').top
        );
    });

    it('has targets of at least 36px on a touch screen, also to hide and show the panel', async () => {
        await render(1024, true);
        onTestFinished(applyTouchStyles());

        for (const target of [...TARGETS, '[data-testid="side-panel-hide"]']) {
            expect(box(target).height, target).toBeGreaterThanOrEqual(36);
        }
        element.querySelector<HTMLElement>('[data-testid="side-panel-hide"]')!.click();
        fixture.detectChanges();
        expect(box('[data-testid="side-panel-show"]').height).toBeGreaterThanOrEqual(44);
    });

    it.each([820, 1280])(
        'shows both side by side at %i px, the panel hides and shows',
        async width => {
            await render(width, true);
            expect(isShown('ui-side-panel')).toBe(true);
            expect(isShown('main')).toBe(true);
            expect(box('main').left).toBe(box('ui-side-panel').right);
            expect(box('[uiSidePanelRow]').height).toBe(32);
            expect(back()).toBeNull();

            element.querySelector<HTMLElement>('[data-testid="side-panel-hide"]')!.click();
            fixture.detectChanges();
            expect(isShown('ui-side-panel')).toBe(false);

            element.querySelector<HTMLElement>('[data-testid="side-panel-show"]')!.click();
            fixture.detectChanges();
            expect(isShown('ui-side-panel')).toBe(true);

            fixture.componentInstance.isDetail.set(false);
            fixture.detectChanges();
            expect(isShown('ui-side-panel')).toBe(true);
            expect(isShown('main')).toBe(true);
        }
    );
});
