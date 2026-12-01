import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, WritableSignal, input, output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { By } from '@angular/platform-browser';
import { RouterTestingHarness } from '@angular/router/testing';
import { Router, RouterLink, RouterLinkActive, RouterOutlet, provideRouter } from '@angular/router';
import { TranslateLoader, TranslateModule } from '@ngx-translate/core';
import { Observable, Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { page } from 'vitest/browser';
import { TablerIconStub, UiButtonStub, UiLoaderStub, UiTooltipStub } from 'src/testing/stubs';
import { applyTouchQueries } from 'src/testing/touch';
import { WikiEditLeaveGuard } from '../../wiki-edit-leave.guard';
import { ToastNotificationService } from 'src/app/core/toast-notification.service';
import { WikiApi } from '../../api/wiki.api.service';
import { WikiTreeMove } from '../../components/wiki-tree/wiki-tree.component';
import { WikiSearchHit } from '../../model/wiki-tree.model';
import { WikiLayoutStore } from '../../store/wiki-layout.store';
import { WikiTreeStore } from '../../store/wiki-tree.store';
import { WikiShellPage } from './wiki-shell.page';
import { UiListDetailDirective } from 'src/app/ui/components/side-panel/list-detail.directive';
import { UiSidePanelShowComponent } from 'src/app/ui/components/side-panel/components/side-panel-show/side-panel-show.component';
import { UiSidePanelComponent } from 'src/app/ui/components/side-panel/side-panel.component';
import { UiSidePanelRowComponent } from 'src/app/ui/components/side-panel/components/side-panel-row/side-panel-row.component';
import { UiSidePanelSectionComponent } from 'src/app/ui/components/side-panel/components/side-panel-section/side-panel-section.component';
import { SidePanelStore } from 'src/app/ui/components/side-panel/side-panel.store';
// The panel's styles are global (ui.styles.scss) and not loaded by the test setup.
import 'src/app/ui/components/side-panel/side-panel.styles.scss';

@Component({ selector: 'app-wiki-tree', template: '', standalone: true })
class WikiTreeStub {
    public readonly entries = input<unknown>();
    public readonly idProject = input<number>();
    public readonly spaceKind = input<unknown>();
    public readonly idHomePage = input<number | null>(null);
    public readonly activeIdPage = input<number | null>(null);
    public readonly expanded = input<unknown>();
    public readonly canEdit = input<boolean>(false);
    public readonly moved = output<WikiTreeMove>();
}

@Component({ standalone: false, template: '<ui-side-panel-show label="Show" />Detail' })
class DetailStub {}

@Component({ standalone: false, template: '<ui-side-panel-show label="Show" />Edit' })
class EditStub {
    public readonly isLeaveConfirmed = new Subject<boolean>();

    public confirmLeave$(): Observable<boolean> {
        return this.isLeaveConfirmed;
    }
}

class EmptyLoader implements TranslateLoader {
    public getTranslation(): Observable<Record<string, string>> {
        return of({});
    }
}

const hit: WikiSearchHit = {
    idPage: 3,
    idSpace: 2,
    slug: 'deploy',
    title: 'Deploy',
    summary: '',
    snippet: 'how we <<deploy>>',
    score: 1
};

interface MoveSetup {
    readonly move$: () => Observable<void>;
    readonly showError: ReturnType<typeof vi.fn>;
    readonly reload: ReturnType<typeof vi.fn>;
}

async function configure(
    responses: Subject<WikiSearchHit[]>,
    loadTree$: () => Observable<unknown> = () => of(null),
    moves?: MoveSetup
): Promise<void> {
    await TestBed.configureTestingModule({
        declarations: [
            WikiShellPage,
            DetailStub,
            EditStub,
            UiListDetailDirective,
            UiSidePanelShowComponent,
            UiSidePanelComponent,
            UiSidePanelSectionComponent,
            UiSidePanelRowComponent
        ],
        imports: [
            TranslateModule.forRoot({
                loader: { provide: TranslateLoader, useClass: EmptyLoader }
            }),
            RouterOutlet,
            RouterLink,
            RouterLinkActive,
            TablerIconStub,
            UiButtonStub,
            UiLoaderStub,
            UiTooltipStub,
            WikiTreeStub
        ],
        providers: [
            provideRouter([
                {
                    path: 'project/:idProject/wiki',
                    component: WikiShellPage,
                    children: [
                        {
                            path: 'project/:slug/edit',
                            component: EditStub,
                            canDeactivate: [WikiEditLeaveGuard.canDeactivate]
                        },
                        { path: '**', component: DetailStub }
                    ]
                },
                { path: '**', children: [] }
            ]),
            { provide: WikiApi, useValue: { search$: () => responses, move$: moves?.move$ } },
            { provide: ToastNotificationService, useValue: { showError: moves?.showError } },
            {
                provide: WikiTreeStore,
                useValue: {
                    tree: signal(moves ? { nodes: [] } : null),
                    groups: signal(moves ? { always: [], shared: [], project: [] } : null),
                    reload: moves?.reload,
                    expanded: signal(new Set()),
                    projectSpace: signal(null),
                    sharedSpace: signal(null),
                    load$: loadTree$,
                    kindOfSpace: () => 'project',
                    expandPathTo: () => undefined
                }
            }
        ]
    }).compileComponents();
}

async function render(
    responses: Subject<WikiSearchHit[]>,
    loadTree$?: () => Observable<unknown>
): Promise<ComponentFixture<WikiShellPage>> {
    await configure(responses, loadTree$);
    const fixture = TestBed.createComponent(WikiShellPage);
    fixture.detectChanges();
    return fixture;
}

function type(fixture: ComponentFixture<WikiShellPage>, text: string): void {
    const input = fixture.nativeElement.querySelector(
        '[data-testid="wiki-search"]'
    ) as HTMLInputElement;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
}

function find(fixture: ComponentFixture<WikiShellPage>, testId: string): Element | null {
    return (fixture.nativeElement as HTMLElement).querySelector(`[data-testid="${testId}"]`);
}

/** The tree panel is there and takes room; hidden, it keeps its element but no box. */
function isTreeShown(fixture: ComponentFixture<WikiShellPage>): boolean {
    const nav = find(fixture, 'wiki-nav');
    return nav !== null && nav.getBoundingClientRect().width > 0;
}

async function waitForDebounce(fixture: ComponentFixture<WikiShellPage>): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, 300));
    fixture.detectChanges();
}

afterEach(async () => {
    vi.restoreAllMocks();
    await page.viewport(1280, 800);
});

describe('WikiShellPage search', () => {
    it('shows a loader instead of "nothing found" until the answer arrives', async () => {
        const responses = new Subject<WikiSearchHit[]>();
        const fixture = await render(responses);

        type(fixture, 'deploy');
        expect(find(fixture, 'side-panel-loading')).not.toBeNull();
        expect(find(fixture, 'wiki-search-empty')).toBeNull();

        await waitForDebounce(fixture);
        expect(find(fixture, 'side-panel-loading')).not.toBeNull();
        expect(find(fixture, 'wiki-search-empty')).toBeNull();

        responses.next([hit]);
        fixture.detectChanges();
        expect(find(fixture, 'side-panel-loading')).toBeNull();
        expect(find(fixture, 'wiki-search-hit')?.textContent).toContain('Deploy');
    });

    it('says nothing was found only after an empty answer', async () => {
        const responses = new Subject<WikiSearchHit[]>();
        const fixture = await render(responses);

        type(fixture, 'nothing');
        await waitForDebounce(fixture);
        responses.next([]);
        fixture.detectChanges();

        expect(find(fixture, 'side-panel-loading')).toBeNull();
        expect(find(fixture, 'wiki-search-empty')).not.toBeNull();
    });

    it('keeps the previous results visible while the next search runs', async () => {
        const responses = new Subject<WikiSearchHit[]>();
        const fixture = await render(responses);

        type(fixture, 'deploy');
        await waitForDebounce(fixture);
        responses.next([hit]);
        fixture.detectChanges();

        type(fixture, 'deploy steps');
        expect(find(fixture, 'wiki-search-loading')).not.toBeNull();
        expect(find(fixture, 'wiki-search-hit')).not.toBeNull();
    });
});

describe('WikiShellPage tree loading', () => {
    it('shows a loader instead of the tree until it arrives', async () => {
        const fixture = await render(new Subject<WikiSearchHit[]>());
        const store = TestBed.inject(WikiTreeStore);
        expect(find(fixture, 'side-panel-loading')).not.toBeNull();

        (store.tree as WritableSignal<unknown>).set({ spaces: [], nodes: [] });
        fixture.detectChanges();

        expect(find(fixture, 'side-panel-loading')).toBeNull();
    });

    it('stops the loader when the tree fails to load', async () => {
        const fixture = await render(new Subject<WikiSearchHit[]>(), () =>
            throwError(() => new Error('500'))
        );

        expect(find(fixture, 'side-panel-loading')).toBeNull();
    });
});

describe('WikiShellPage tree toggle', () => {
    afterEach(() => localStorage.removeItem('sidePanelHidden'));

    it('hides the tree without leaving a strip behind and brings it back', async () => {
        localStorage.removeItem('sidePanelHidden');
        const fixture = await render(new Subject<WikiSearchHit[]>());
        const element = fixture.nativeElement as HTMLElement;
        expect(isTreeShown(fixture)).toBe(true);

        element.querySelector<HTMLElement>('[data-testid="side-panel-hide"]')?.click();
        fixture.detectChanges();
        expect(isTreeShown(fixture)).toBe(false);
        expect(element.querySelector('.wiki-main')!.getBoundingClientRect().left).toBe(
            element.querySelector('.wiki-shell')!.getBoundingClientRect().left
        );

        TestBed.inject(WikiLayoutStore).show();
        fixture.detectChanges();
        expect(isTreeShown(fixture)).toBe(true);
    });

    it('hiding the wiki tree hides the Messages panel too', async () => {
        localStorage.removeItem('sidePanelHidden');
        const fixture = await render(new Subject<WikiSearchHit[]>());

        (find(fixture, 'side-panel-hide') as HTMLElement).click();

        expect(TestBed.inject(SidePanelStore).isHidden()).toBe(true);
    });
});

describe('WikiShellPage tree on narrow screens', () => {
    beforeEach(() => page.viewport(900, 800));

    it('lays the tree over the page instead of squeezing it and closes it on a tap outside', async () => {
        const fixture = await render(new Subject<WikiSearchHit[]>());
        const element = fixture.nativeElement as HTMLElement;
        const main = element.querySelector<HTMLElement>('.wiki-main')!;
        expect(isTreeShown(fixture)).toBe(false);
        const width = main.getBoundingClientRect().width;

        TestBed.inject(WikiLayoutStore).show();
        fixture.detectChanges();
        const nav = find(fixture, 'wiki-nav') as HTMLElement;
        expect(getComputedStyle(nav).position).toBe('absolute');
        expect(main.getBoundingClientRect().width).toBe(width);

        (find(fixture, 'wiki-nav-backdrop') as HTMLElement).click();
        fixture.detectChanges();
        expect(isTreeShown(fixture)).toBe(false);
    });

    it('closes the tree after navigating to a page', async () => {
        const fixture = await render(new Subject<WikiSearchHit[]>());
        TestBed.inject(WikiLayoutStore).show();
        fixture.detectChanges();
        expect(isTreeShown(fixture)).toBe(true);

        await TestBed.inject(Router).navigateByUrl('/project/1/wiki/project/deploy');
        fixture.detectChanges();
        expect(isTreeShown(fixture)).toBe(false);
    });
});

describe('WikiShellPage on a tablet', () => {
    it('keeps the tree beside the page, without an overlay', async () => {
        onTestFinished(applyTouchQueries());
        await page.viewport(820, 1180);
        const fixture = await render(new Subject<WikiSearchHit[]>());
        TestBed.inject(WikiLayoutStore).show();
        fixture.detectChanges();

        const nav = find(fixture, 'wiki-nav')!;
        expect(getComputedStyle(nav).position).not.toBe('absolute');
        expect(find(fixture, 'wiki-nav-backdrop')).toBeNull();
        expect(
            (fixture.nativeElement as HTMLElement)
                .querySelector('.wiki-main')!
                .getBoundingClientRect().left
        ).toBe(nav.getBoundingClientRect().right);
    });
});

describe('WikiShellPage on a phone', () => {
    let harness: RouterTestingHarness;

    const shown = (selector: string): boolean => {
        const element = harness.routeNativeElement!.querySelector(selector);
        return element !== null && element.getBoundingClientRect().width > 0;
    };
    const back = (): HTMLElement =>
        harness.routeNativeElement!.querySelector<HTMLElement>('[data-testid="list-detail-back"]')!;

    async function open(url: string): Promise<void> {
        await page.viewport(390, 844);
        await configure(new Subject<WikiSearchHit[]>());
        harness = await RouterTestingHarness.create();
        await harness.navigateByUrl(url);
        harness.detectChanges();
    }

    it.each(['/project/1/wiki', '/project/1/wiki?from=mail'])('shows the list at %s', async url => {
        await open(url);

        expect(shown('[data-testid="wiki-nav"]')).toBe(true);
        expect(shown('[data-testid="wiki-nav-backdrop"]')).toBe(false);
        expect(shown('.wiki-main')).toBe(false);
        expect(
            harness
                .routeNativeElement!.querySelector('[data-testid="wiki-search"]')!
                .getBoundingClientRect().top
        ).toBeGreaterThan(
            harness
                .routeNativeElement!.querySelector('[data-testid="wiki-trash-link"]')!
                .getBoundingClientRect().top
        );
    });

    it.each([
        'project/deploy',
        'instance/deploy',
        'project/deploy/edit',
        'project/deploy/history',
        'new',
        'trash',
        'proposals',
        'proposals/3'
    ])('shows %s alone and links back to the list', async path => {
        await open(`/project/1/wiki/${path}`);
        expect(shown('[data-testid="wiki-nav"]')).toBe(false);
        expect(shown('.wiki-main')).toBe(true);
        expect(back().getAttribute('aria-label')).toBe('HOME.WIKI');
        expect(back().getAttribute('href')).toBe('/project/1/wiki');
    });

    it('goes back to the list', async () => {
        await open('/project/1/wiki/trash');

        back().click();
        await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/project/1/wiki'));
        harness.detectChanges();

        expect(shown('[data-testid="wiki-nav"]')).toBe(true);
        expect(shown('.wiki-main')).toBe(false);
    });

    it('asks before the way back drops an unsaved edit', async () => {
        await open('/project/1/wiki/project/deploy/edit');
        const edit = harness.routeDebugElement!.query(
            debug => debug.componentInstance instanceof EditStub
        ).componentInstance as EditStub;

        back().click();
        await vi.waitFor(() => expect(edit.isLeaveConfirmed.observed).toBe(true));
        edit.isLeaveConfirmed.next(false);
        await harness.fixture.whenStable();

        expect(TestBed.inject(Router).url).toBe('/project/1/wiki/project/deploy/edit');
        expect(shown('.wiki-main')).toBe(true);
    });

    describe('moving a page in the tree', () => {
        async function move(error: HttpErrorResponse): Promise<MoveSetup> {
            const moves: MoveSetup = {
                move$: () => throwError(() => error),
                showError: vi.fn(),
                reload: vi.fn()
            };
            await configure(new Subject(), () => of(null), moves);
            const fixture = TestBed.createComponent(WikiShellPage);
            fixture.detectChanges();
            const tree = fixture.debugElement.query(By.directive(WikiTreeStub))
                .componentInstance as WikiTreeStub;
            tree.moved.emit({ idPage: 4, idParent: 1, idPrev: null, idNext: null });
            return moves;
        }

        it('says the page was not moved when the connection is down', async () => {
            const moves = await move(new HttpErrorResponse({ status: 0 }));

            expect(moves.showError).toHaveBeenCalledWith('WIKI.TREE.MOVE_OFFLINE');
            expect(moves.reload).toHaveBeenCalled();
        });

        it('leaves other errors to the interceptor and reloads the tree', async () => {
            const moves = await move(new HttpErrorResponse({ status: 422 }));

            expect(moves.showError).not.toHaveBeenCalled();
            expect(moves.reload).toHaveBeenCalled();
        });
    });
});
