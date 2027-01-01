import { Component, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { TranslateLoader, TranslateModule } from '@ngx-translate/core';
import { Observable, Subject, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { HotkeyService, ProjectPickerHandler } from 'src/app/core/command/hotkey.service';
import { Project } from 'src/app/project/model/project.model';
import { WindowService } from 'src/app/shared/window/window.service';
import { UiDividerComponent } from 'src/app/ui/components/divider/divider.component';
import { UiPopoverComponent } from 'src/app/ui/components/popover/popover.component';
import { UiSheetGrabComponent } from 'src/app/ui/components/sheet-grab/sheet-grab.component';
import { UiTooltipComponent } from 'src/app/ui/components/tooltip/tooltip.component';
import { UiTooltipDirective } from 'src/app/ui/directives/tooltip.directive';
import { settledSheet } from 'src/testing/sheet';
import { AvatarModule } from 'src/app/shared/avatar/avatar.module';
import { TablerIconStub } from 'src/testing/stubs';
import { applyTouchStyles } from 'src/testing/touch';
import { ProjectSwitcherVariant } from '../../constants/project-switcher-variant.enum';
import { ProjectContextStore } from '../../store/project-context.store';
import { ProjectSwitcherComponent } from './project-switcher.component';
// The sheet is styled globally.
import 'src/styles.scss';

@Component({ selector: 'app-page-stub', template: '', standalone: true })
class PageStub {}

class EmptyLoader implements TranslateLoader {
    public getTranslation(): Observable<Record<string, string>> {
        return of({});
    }
}

const project = (idProject: number, name: string): Project => ({
    idProject,
    name,
    color: '#1a3263'
});

const PROJECTS = [
    project(1, 'Alpha'),
    project(2, 'Beta'),
    project(3, 'Gamma'),
    project(4, 'Delta')
];

interface Setup {
    element: HTMLElement;
    router: Router;
    upsert: ReturnType<typeof vi.fn>;
    picker: () => ProjectPickerHandler | null;
    windowClose$: Subject<Project | null>;
}

async function setup(
    url: string,
    idProject = 1,
    idsRecent = [1, 3],
    isRail = false
): Promise<Setup> {
    const projects = signal<Project[]>(PROJECTS);
    const idRoute = signal(idProject);
    const context = {
        projects,
        recent: computed(() => idsRecent.map(id => projects().find(p => p.idProject === id)!)),
        idProject: idRoute,
        isOnProjectRoute: signal(url.startsWith('/project')),
        project: computed(() => projects().find(p => p.idProject === idRoute()) ?? null),
        upsert: vi.fn((p: Project) => projects.set([...projects(), p]))
    };
    let picker: ProjectPickerHandler | null = null;
    const windowClose$ = new Subject<Project | null>();

    await TestBed.configureTestingModule({
        declarations: [
            ProjectSwitcherComponent,
            UiPopoverComponent,
            UiSheetGrabComponent,
            UiDividerComponent,
            UiTooltipDirective,
            UiTooltipComponent
        ],
        imports: [
            AvatarModule,
            TranslateModule.forRoot({
                loader: { provide: TranslateLoader, useClass: EmptyLoader }
            }),
            TablerIconStub
        ],
        providers: [
            provideRouter([{ path: '**', component: PageStub }]),
            { provide: ProjectContextStore, useValue: context },
            {
                provide: HotkeyService,
                useValue: {
                    registerProjectPicker: (handler: ProjectPickerHandler | null) =>
                        (picker = handler)
                }
            }
        ]
    })
        .overrideComponent(ProjectSwitcherComponent, {
            set: {
                providers: [
                    {
                        provide: WindowService,
                        useValue: { open: () => ({ onClose: windowClose$.asObservable() }) }
                    }
                ]
            }
        })
        .compileComponents();
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    const fixture = TestBed.createComponent(ProjectSwitcherComponent);
    fixture.componentRef.setInput(
        'variant',
        isRail ? ProjectSwitcherVariant.Rail : ProjectSwitcherVariant.Side
    );
    // As wide as the side menu, folded or not.
    (fixture.nativeElement as HTMLElement).style.width = isRail ? '3.25rem' : '12rem';
    fixture.autoDetectChanges();
    await fixture.whenStable();
    return {
        element: fixture.nativeElement,
        router,
        upsert: context.upsert,
        picker: () => picker,
        windowClose$
    };
}

const trigger = (element: HTMLElement): HTMLButtonElement =>
    element.querySelector<HTMLButtonElement>('[data-testid="project-switcher"]')!;

const search = (): HTMLInputElement =>
    document.querySelector<HTMLInputElement>('[data-testid="project-switcher-search"]')!;

const optionNames = (): string[] =>
    [...document.querySelectorAll('[data-testid="project-switcher-option"]')].map(
        o => o.textContent?.trim().replace(/^\S+\s+/, '') ?? ''
    );

const headings = (): string[] =>
    [...document.querySelectorAll('.picker__heading')].map(h => h.textContent?.trim() ?? '');

function type(value: string): void {
    search().value = value;
    search().dispatchEvent(new Event('input'));
}

function press(key: string): void {
    search().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
}

describe('ProjectSwitcherComponent', () => {
    it('shows the current project with its two-letter tile', async () => {
        const { element } = await setup('/project/2/view', 2);

        expect(trigger(element).textContent).toContain('Beta');
        expect(trigger(element).querySelector('.tile')?.textContent?.trim()).toBe('BE');
    });

    it('shows round tiles in the trigger and in the list', async () => {
        const { element } = await setup('/project/2/view', 2);
        trigger(element).click();
        await vi.waitFor(() => expect(optionNames().length).toBeGreaterThan(0));

        const tiles = [
            trigger(element).querySelector('.tile')!,
            ...document.querySelectorAll('[data-testid="project-switcher-option"] .tile')
        ];
        expect(tiles.length).toBeGreaterThan(1);
        for (const tile of tiles) {
            expect(getComputedStyle(tile).borderRadius).toBe('50%');
        }
    });

    it('shows only the tile in the rail and names the project on focus', async () => {
        const { element } = await setup('/project/2/view', 2, [1, 3], true);
        const button = trigger(element).getBoundingClientRect();
        const tile = trigger(element).querySelector('.tile')!.getBoundingClientRect();

        expect(tile.left - button.left).toBeCloseTo(button.right - tile.right, 0);
        expect(
            trigger(element).querySelector('.switcher__name')!.getBoundingClientRect().width
        ).toBe(0);
        expect(trigger(element).getAttribute('aria-label')).toContain('Beta');

        trigger(element).focus();

        await vi.waitFor(() =>
            expect(document.querySelector('.ui-tooltip')?.textContent?.trim()).toBe('Beta (P)')
        );
    });

    it('lists recent projects first, then the rest, and marks the current one', async () => {
        const { element } = await setup('/project/1/view');

        trigger(element).click();

        await vi.waitFor(() => expect(optionNames()).toEqual(['Alpha', 'Gamma', 'Beta', 'Delta']));
        expect(headings()).toEqual(['PROJECT.SWITCHER.RECENT', 'PROJECT.SWITCHER.ALL']);
        const current = document.querySelectorAll('[aria-current="true"]');
        expect(current).toHaveLength(1);
        expect(current[0].textContent).toContain('Alpha');
        expect(document.activeElement).toBe(search());
    });

    it('searches across both groups', async () => {
        const { element } = await setup('/project/1/view');
        trigger(element).click();

        type('ta');

        await vi.waitFor(() => expect(optionNames()).toEqual(['Beta', 'Delta']));
        expect(headings()).toEqual(['PROJECT.SWITCHER.RESULTS']);
    });

    it('says so when nothing matches', async () => {
        const { element } = await setup('/project/1/view');
        trigger(element).click();

        type('zzz');

        await vi.waitFor(() =>
            expect(document.querySelector('.picker__empty')?.textContent).toContain(
                'PROJECT.SWITCHER.NO_RESULTS'
            )
        );
    });

    it('switches with the keyboard and keeps the issue view', async () => {
        const { element, router } = await setup('/project/1/issue/view/kanban');
        trigger(element).click();

        press('ArrowDown');
        press('Enter');

        await vi.waitFor(() => expect(router.url).toBe('/project/3/issue/view/kanban'));
        expect(document.querySelector('[data-testid="project-switcher-search"]')).toBeNull();
        expect(document.activeElement).toBe(trigger(element));
    });

    it('opens the project overview from an issue detail', async () => {
        const { element, router } = await setup('/project/1/issue/123');
        trigger(element).click();

        type('delta');
        press('Enter');

        await vi.waitFor(() => expect(router.url).toBe('/project/4/view'));
    });

    it('opens the overview of the side menu project from a page outside the project', async () => {
        const { element, router } = await setup('/message/1/team/view');
        trigger(element).click();

        press('Enter');

        await vi.waitFor(() => expect(router.url).toBe('/project/1/view'));
    });

    it('closes on Escape and returns focus to the trigger', async () => {
        const { element } = await setup('/project/1/view');
        trigger(element).click();

        press('Escape');

        await vi.waitFor(() =>
            expect(trigger(element).getAttribute('aria-expanded')).toBe('false')
        );
        expect(document.activeElement).toBe(trigger(element));
    });

    it('opens from the p shortcut', async () => {
        const { element, picker } = await setup('/project/1/view');

        picker()?.open();

        await vi.waitFor(() => expect(trigger(element).getAttribute('aria-expanded')).toBe('true'));
        expect(document.activeElement).toBe(search());
    });

    it('adds a newly created project to the list', async () => {
        const { element, upsert, windowClose$ } = await setup('/project/1/view');
        trigger(element).click();

        document.querySelector<HTMLElement>('[data-testid="project-switcher-new"]')?.click();
        windowClose$.next(project(5, 'Epsilon'));

        expect(upsert).toHaveBeenCalledWith(project(5, 'Epsilon'));
        trigger(element).click();
        await vi.waitFor(() => expect(optionNames()).toContain('Epsilon'));
    });

    it.each([
        [820, 1180, true],
        [820, 1180, false],
        [1024, 768, true],
        [1024, 768, false]
    ])('keeps the picker on a %i × %i screen (rail: %s)', async (width, height, isRail) => {
        await page.viewport(width, height);
        try {
            const { element } = await setup('/project/1/view', 1, [1, 3], isRail);

            trigger(element).click();

            const box = document.querySelector('.cdk-overlay-pane')!.getBoundingClientRect();
            expect(box.left).toBeGreaterThanOrEqual(0);
            expect(box.top).toBeGreaterThanOrEqual(0);
            expect(box.right).toBeLessThanOrEqual(width);
            expect(box.bottom).toBeLessThanOrEqual(height);
        } finally {
            await page.viewport(1280, 800);
        }
    });

    it.each([true, false])('is finger-sized on a touch tablet (rail: %s)', async isRail => {
        await page.viewport(820, 1180);
        const { element } = await setup('/project/1/view', 1, [1, 3], isRail);
        const restore = applyTouchStyles();
        try {
            // The rail is wider on a touch screen; the menu component's spec covers the width.
            expect(trigger(element).getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
        } finally {
            restore();
            await page.viewport(1280, 800);
        }
    });

    const pickerRows = (): HTMLElement[] => [
        search(),
        ...document.querySelectorAll<HTMLElement>('[data-testid="project-switcher-option"]'),
        document.querySelector<HTMLElement>('[data-testid="project-switcher-new"]')!
    ];

    it('has a finger-sized picker on a touch tablet', async () => {
        await page.viewport(820, 1180);
        const { element } = await setup('/project/1/view');
        trigger(element).click();
        const restore = applyTouchStyles();
        try {
            for (const row of pickerRows()) {
                expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
            }
        } finally {
            restore();
            await page.viewport(1280, 800);
        }
    });

    describe('on a phone', () => {
        beforeEach(() => page.viewport(390, 844));

        afterEach(() => page.viewport(1280, 800));

        it('is finger-sized in the menu', async () => {
            const { element } = await setup('/project/1/view');

            expect(trigger(element).getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
        });

        it('opens a finger-sized sheet without calling the keyboard up', async () => {
            const { element } = await setup('/project/1/view');

            trigger(element).click();

            expect(document.activeElement?.getAttribute('role')).toBe('dialog');
            const box = await settledSheet();
            expect([box.left, box.width, box.bottom]).toEqual([0, 390, 844]);
            for (const row of pickerRows()) {
                const rowBox = row.getBoundingClientRect();
                expect(rowBox.height).toBeGreaterThanOrEqual(44);
                expect(rowBox.right).toBeLessThanOrEqual(390);
            }
        });

        it('keeps the search and the new project in view while the projects scroll', async () => {
            await page.viewport(390, 400);
            const { element } = await setup('/project/1/view');
            trigger(element).click();
            const box = await settledSheet();
            const list = document.querySelector('.picker__list')!;

            expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
            const rows = pickerRows();
            for (const row of [rows[0], rows[rows.length - 1]]) {
                expect(row.getBoundingClientRect().top).toBeGreaterThanOrEqual(box.top);
                expect(row.getBoundingClientRect().bottom).toBeLessThanOrEqual(400);
            }
        });

        it('gives the focus back to the trigger on Escape', async () => {
            const { element } = await setup('/project/1/view');
            trigger(element).click();

            document.body.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
            );

            await vi.waitFor(() => expect(document.activeElement).toBe(trigger(element)));
        });
    });
});
