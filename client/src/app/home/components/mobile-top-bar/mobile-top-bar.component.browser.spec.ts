import { Component, computed, input, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateLoader, TranslateModule } from '@ngx-translate/core';
import {
    IconCheck,
    IconPlus,
    IconSearch,
    IconSelector,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { Observable, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { HotkeyService } from 'src/app/core/command/hotkey.service';
import { TrackerControlVariant } from 'src/app/shared/tracker/constants/tracker-control-variant.enum';
import { UiModule } from 'src/app/ui/ui.module';
import { settledSheet } from 'src/testing/sheet';
import { ProjectContextStore } from '../../store/project-context.store';
import { AvatarModule } from 'src/app/shared/avatar/avatar.module';
import { ProjectSwitcherComponent } from '../project-switcher/project-switcher.component';
import { MobileTopBarComponent } from './mobile-top-bar.component';
// The tokens live in the global styles.
import 'src/styles.scss';

@Component({
    selector: 'app-tracker-control',
    // As wide as the running timer.
    template:
        '<span data-testid="tracker" style="display: block; width: 32px">{{ variant() }}</span>',
    standalone: false
})
class TrackerControlStub {
    public readonly variant = input<TrackerControlVariant>();
}

class LabelLoader implements TranslateLoader {
    public getTranslation(): Observable<Record<string, Record<string, string>>> {
        return of({ HOME: { BOARD: 'Board' }, PROJECT: { SETTINGS: 'Project settings' } });
    }
}

describe('MobileTopBarComponent', () => {
    const registerProjectPicker = vi.fn();

    beforeEach(() => page.viewport(390, 844));

    afterEach(async () => {
        registerProjectPicker.mockClear();
        await page.viewport(1280, 800);
    });

    async function render(
        projectName: string | null = 'DevToolbox',
        titleKey = 'HOME.BOARD'
    ): Promise<HTMLElement> {
        const project = projectName ? { idProject: 1, name: projectName, color: '#123456' } : null;
        await TestBed.configureTestingModule({
            declarations: [MobileTopBarComponent, ProjectSwitcherComponent, TrackerControlStub],
            imports: [
                AvatarModule,
                UiModule,
                TranslateModule.forRoot({
                    loader: { provide: TranslateLoader, useClass: LabelLoader },
                    fallbackLang: 'en'
                }),
                TablerIconComponent
            ],
            providers: [
                provideRouter([]),
                provideTablerIcons({ IconCheck, IconPlus, IconSearch, IconSelector }),
                {
                    provide: ProjectContextStore,
                    useValue: {
                        idProject: signal(project?.idProject ?? null),
                        project: signal(project),
                        projects: signal(project ? [project] : []),
                        recent: computed(() => []),
                        isOnProjectRoute: signal(true)
                    }
                },
                { provide: HotkeyService, useValue: { registerProjectPicker } }
            ]
        }).compileComponents();
        const fixture = TestBed.createComponent(MobileTopBarComponent);
        fixture.componentRef.setInput('titleKey', titleKey);
        fixture.autoDetectChanges();
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    const LONG_NAME = 'A project with a name that is much longer than any phone is';

    const box = (element: HTMLElement, selector: string): DOMRect =>
        element.querySelector(selector)!.getBoundingClientRect();
    const title = (element: HTMLElement): HTMLElement =>
        element.querySelector<HTMLElement>('[data-testid="mobile-top-bar-title"]')!;

    /** To the fraction of a pixel, which is enough for an ellipsis. */
    function textWidth(element: HTMLElement): number {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect().width;
    }

    it('is 48px high with the project button, the section and the timer in a row', async () => {
        const element = await render();

        expect(element.getBoundingClientRect().height).toBe(48);
        const row = [
            '[data-testid="project-switcher"] .tile',
            '.switcher__name',
            '.switcher__chevron',
            '[data-testid="mobile-top-bar-title"]',
            '[data-testid="tracker"]'
        ].map(selector => box(element, selector));
        for (let i = 0; i < row.length; i++) {
            expect(row[i].width).toBeGreaterThan(0);
            expect(row[i].top).toBeGreaterThanOrEqual(0);
            expect(row[i].bottom).toBeLessThanOrEqual(48);
            expect(row[i].left).toBeGreaterThanOrEqual(i ? row[i - 1].right : 0);
        }
        const name = element.querySelector('.switcher__name')!;
        expect(name.textContent).toBe('DevToolbox');
        expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
        expect(title(element).textContent).toBe('Board');
    });

    it.each([390, 360])('shows both names whole on a %i px phone', async width => {
        await page.viewport(width, 844);
        const element = await render('DevToolbox', 'PROJECT.SETTINGS');

        const name = element.querySelector<HTMLElement>('.switcher__name')!;
        for (const text of [name, title(element)]) {
            expect(textWidth(text)).toBeLessThanOrEqual(text.getBoundingClientRect().width);
        }
    });

    it('names the project and the section in the size of the titles below', async () => {
        const element = await render();
        const probe = document.createElement('span');
        probe.style.fontSize = 'var(--font-size-m)';
        element.append(probe);
        const size = getComputedStyle(probe).fontSize;

        expect(getComputedStyle(element.querySelector('.switcher__name')!).fontSize).toBe(size);
        expect(getComputedStyle(title(element)).fontSize).toBe(size);
        expect(box(element, '[data-testid="project-switcher"]').left).toBe(14);
        expect(box(element, '[data-testid="tracker"]').right).toBe(390 - 14);
    });

    it('gives the project button the height of the bar to tap', async () => {
        const element = await render();
        const button = element.querySelector('[data-testid="project-switcher"]')!;
        const { left, width } = button.getBoundingClientRect();

        expect(width).toBeGreaterThanOrEqual(44);
        for (const y of [2, 24, 45]) {
            expect(button.contains(document.elementFromPoint(left + width / 2, y))).toBe(true);
        }
    });

    it('opens the projects', async () => {
        const element = await render();

        await userEvent.click(element.querySelector('[data-testid="project-switcher"]')!);

        expect((await settledSheet()).width).toBe(390);
        expect(document.querySelector('[data-testid="project-switcher-option"]')).not.toBeNull();
    });

    it.each([390, 360, 320])(
        'cuts the project, never the section or the timer on a %i px phone',
        async width => {
            await page.viewport(width, 844);
            const element = await render(LONG_NAME, 'PROJECT.SETTINGS');

            expect(title(element).textContent).toBe('Project settings');
            expect(textWidth(title(element))).toBeLessThanOrEqual(
                title(element).getBoundingClientRect().width
            );
            expect(box(element, '[data-testid="tracker"]').width).toBe(32);
            expect(box(element, '[data-testid="tracker"]').right).toBeLessThanOrEqual(width);
            const button = box(element, '[data-testid="project-switcher"]');
            expect(button.right).toBeLessThanOrEqual(title(element).getBoundingClientRect().left);
            const tile = box(element, '[data-testid="project-switcher"] .tile');
            const chevron = box(element, '.switcher__chevron');
            expect(tile.left).toBeGreaterThanOrEqual(button.left);
            expect(tile.right).toBeLessThanOrEqual(chevron.left);
            expect(chevron.right).toBeLessThanOrEqual(button.right);
            expect(element.scrollWidth).toBeLessThanOrEqual(width);
        }
    );

    it('leaves the tile alone rather than a letter or two of the project', async () => {
        await page.viewport(320, 844);
        const element = await render(LONG_NAME, 'A section that takes all the room');

        const tile = box(element, '[data-testid="project-switcher"] .tile');
        expect(box(element, '.switcher__name').top).toBeGreaterThanOrEqual(tile.bottom);
        const { left, width } = box(element, '[data-testid="project-switcher"]');
        for (const y of [2, 24, 45]) {
            expect(document.elementFromPoint(left + width / 2, y)?.className).not.toContain('name');
        }
    });

    it('shows the section alone without a project', async () => {
        const element = await render(null);

        expect(element.querySelector('[data-testid="project-switcher"]')).toBeNull();
        expect(element.textContent).toContain('Board');
    });

    it('holds the small timer', async () => {
        const element = await render();

        expect(element.querySelector('[data-testid="tracker"]')!.textContent).toBe(
            TrackerControlVariant.Mini
        );
    });

    it('leaves the P shortcut to the side menu', async () => {
        await render();

        expect(registerProjectPicker).not.toHaveBeenCalled();
    });
});
