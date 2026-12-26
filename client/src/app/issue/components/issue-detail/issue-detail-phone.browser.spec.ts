import { Component, ElementRef, forwardRef, inject, input, output, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, NEVER, Observable, Subject, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunStore } from 'src/app/agent/store/agent-run.store';
import { CommandPaletteService } from 'src/app/core/command/command-palette.service';
import { IssueRelationStore } from 'src/app/issue/store/issue-relation.store';
import { LinkScope } from 'src/app/link/service/link-scope.service';
import { SavedViewApi } from 'src/app/project/api/saved-view.api.service';
import { ProjectStore } from 'src/app/project/project.store';
import { SavedViewStore } from 'src/app/project/store/saved-view.store';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { Track } from 'src/app/shared/tracker/model/track.model';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';
import { UiSaveState } from 'src/app/ui/components/save-status/save-status-chip.component';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { Fixtures } from 'src/testing/fixtures';
import { sheetBackdrop, sheetPane } from 'src/testing/sheet';
import { IssueCreateDialogStub, TablerIconStub } from 'src/testing/stubs';
import { IssueApi } from '../../api/issue.api.service';
import { IssueInfoSection } from '../../constants/issue-info-section.enum';
import { IssueViewMode } from '../../constants/issue-view-modes.enum';
import { IssueDetailsRequest } from '../../entity/issue-details-request.entity';
import { Issue } from '../../model/issue.model';
import { IssueLastViewStorage } from '../../util/issue-last-view.storage';
import { IssueInfoComponent } from './components/issue-info/issue-info.component';
import { IssueDetailPage } from './issue-detail.page';
import 'src/tailwind.css';
import 'src/styles.scss';

const ACTIONS: UiMenuItem[] = [{ label: 'Clone', command: () => undefined }];

@Component({
    selector: 'app-issue-info',
    template: '<input class="info-field" />',
    // The page finds the form by the class of the real component.
    providers: [{ provide: IssueInfoComponent, useExisting: forwardRef(() => IssueInfoStub) }]
})
class IssueInfoStub {
    public static created = 0;
    /** The form of the page; a closed sheet keeps it out of the rendered tree. */
    public static last: IssueInfoStub;

    public readonly issue = input<Issue | null>(null);
    public readonly project = input<unknown>(null);
    public readonly agentRun = input<unknown>(null);
    public readonly section = input<IssueInfoSection | null>(null);
    public readonly splitRequested = output<Issue>();
    public readonly trackAdded = output<Track>();
    public readonly deleteRequested = output<Issue>();
    public readonly cancelAgentRun = output<void>();
    public readonly continueAgentRun = output<void>();
    public readonly restartAgentRun = output<void>();

    public readonly currentIssue = signal<Issue | null>(null);
    public readonly saveStatus = signal(UiSaveState.Idle);
    public readonly actions = signal<UiMenuItem[]>(ACTIONS);
    public readonly hasDevelopment = signal(true);
    public readonly states = signal([Fixtures.state()]);
    public readonly severities = signal([Fixtures.severity()]);
    public readonly issueTypes = signal([Fixtures.issueType()]);
    public readonly usersMap = signal(new Map([[1, Fixtures.user()]]));

    public constructor() {
        IssueInfoStub.created++;
        IssueInfoStub.last = this;
    }
}

@Component({ selector: 'app-issue-activity-feed', template: '' })
class ActivityFeedStub {
    public static created = 0;

    public readonly idIssue = input<number | null>(null);
    public readonly idIssuePublic = input<number | null>(null);
    public readonly idProject = input<number>(0);
    public readonly pendingTrack = input<Track | null>(null);
    public readonly agentRun = input<unknown>(null);
    public readonly isSendingAgentFeedback = input<boolean>(false);
    public readonly approveAgentRun = output<void>();
    public readonly approveAgentRunMockup = output<unknown>();
    public readonly sendAgentFeedback = output<void>();

    public constructor() {
        ActivityFeedStub.created++;
    }
}

@Component({
    selector: 'app-issue-phone-header',
    template: '<button type="button" class="origin">open</button>'
})
class PhoneHeaderStub {
    public readonly issue = input<Issue | null>(null);
    public readonly states = input<unknown[]>([]);
    public readonly severities = input<unknown[]>([]);
    public readonly issueTypes = input<unknown[]>([]);
    public readonly usersMap = input<Map<number, unknown>>(new Map());
    public readonly detailsRequested = output<IssueDetailsRequest>();

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    /** Presses the button of the header that asks for a section. */
    public ask(section: IssueInfoSection): HTMLElement {
        const origin = this.host.nativeElement.querySelector('.origin') as HTMLElement;
        origin.focus();
        this.detailsRequested.emit({ section, origin });
        return origin;
    }
}

@Component({ selector: 'app-issue-phone-bar', template: '' })
class PhoneBarStub {
    public readonly backLink = input<unknown[]>([]);
    public readonly backQueryParams = input<Record<string, unknown> | null>(null);
    public readonly actions = input<UiMenuItem[]>([]);
    public readonly saveStatus = input<UiSaveState>(UiSaveState.Idle);
    public readonly run = input<unknown>(null);
    public readonly detailsRequested = output<IssueDetailsRequest>();
}

@Component({ selector: 'app-split-dialog-host', template: '' })
class SplitDialogHostStub {
    public open(_issue: Issue): void {
        return;
    }
}

const ISSUE = Fixtures.issue({ idIssue: 10, idIssuePublic: 5, idProject: 1, title: 'X' });

describe('IssueDetailPage on a phone (browser)', () => {
    let fixture: ComponentFixture<IssueDetailPage>;
    let isPhone: ReturnType<typeof signal<boolean>>;

    function configure(idIssuePublic = '5', loaded: Observable<Issue> = of(ISSUE)): void {
        isPhone = signal(true);
        IssueInfoStub.created = 0;
        ActivityFeedStub.created = 0;
        localStorage.clear();
        TestBed.configureTestingModule({
            declarations: [IssueDetailPage],
            imports: [
                TranslateModule.forRoot(),
                UiModule,
                TablerIconStub,
                IssueInfoStub,
                ActivityFeedStub,
                PhoneHeaderStub,
                PhoneBarStub,
                SplitDialogHostStub,
                IssueCreateDialogStub
            ],
            providers: [
                provideNoopAnimations(),
                provideRouter([]),
                {
                    provide: ActivatedRoute,
                    useValue: {
                        paramMap: of(convertToParamMap({ idProject: '1', idIssuePublic }))
                    }
                },
                { provide: IssueApi, useValue: { loadOne$: () => loaded } },
                { provide: ProjectStore, useValue: { project$: of({ idProject: 1 }) } },
                { provide: NoticeService, useValue: { issue$: new Subject() } },
                { provide: I18nService, useValue: { instant: (key: string) => key } },
                { provide: CommandPaletteService, useValue: { setContext: vi.fn() } },
                { provide: SavedViewApi, useValue: { loadByProject$: () => of([]) } },
                SavedViewStore,
                {
                    provide: UiViewportService,
                    useValue: { isPhone, isTablet: signal(false) }
                }
            ]
        }).overrideComponent(IssueDetailPage, {
            set: {
                providers: [
                    {
                        provide: AgentRunStore,
                        useValue: {
                            loadForIssue: vi.fn(),
                            run: signal(null),
                            isSendingFeedback: signal(false)
                        }
                    },
                    LinkScope,
                    { provide: IssueRelationStore, useValue: { open: vi.fn() } }
                ]
            }
        });
    }

    async function render(): Promise<HTMLElement> {
        fixture = TestBed.createComponent(IssueDetailPage);
        fixture.detectChanges();
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    function one<T>(stub: new (...args: never[]) => T): T {
        return fixture.debugElement.query(By.directive(stub)).componentInstance as T;
    }

    function info(): IssueInfoStub {
        return IssueInfoStub.last;
    }

    async function ask(section: IssueInfoSection): Promise<HTMLElement> {
        const origin = one(PhoneHeaderStub).ask(section);
        fixture.detectChanges();
        await fixture.whenStable();
        return origin;
    }

    function tab(section: IssueInfoSection): HTMLElement | null {
        return document.querySelector(`[data-testid="issue-details-seg-${section}"]`);
    }

    function tabs(): string[] {
        return Array.from(document.querySelectorAll('.issue-details-sheet [role="tab"]')).map(
            node => (node as HTMLElement).dataset['testid']?.replace('issue-details-seg-', '') ?? ''
        );
    }

    beforeEach(() => configure());

    afterEach(() => {
        fixture?.destroy();
        localStorage.clear();
    });

    it('on a phone shows the bar, the header and the feed, and no form beside it', async () => {
        const el = await render();

        expect(el.querySelector('app-issue-phone-bar')).not.toBeNull();
        expect(el.querySelector('app-issue-phone-header')).not.toBeNull();
        expect(el.querySelector('app-issue-activity-feed')).not.toBeNull();
        expect(el.querySelector('app-issue-info')).toBeNull();
        expect(el.querySelector('ui-split-pane')?.classList).toContain('ui-split-pane--end-only');
        const feed = el.querySelector('[uiSplitEnd]') as HTMLElement;
        expect(feed.getBoundingClientRect().width).toBe(el.getBoundingClientRect().width);
        expect(getComputedStyle(feed).paddingLeft).toBe('0px');
    });

    it('above a phone shows the split pane with the form and no bar or header', async () => {
        isPhone.set(false);
        const el = await render();

        expect(el.querySelector('[uiSplitStart] app-issue-info')).not.toBeNull();
        expect(el.querySelector('app-issue-phone-bar')).toBeNull();
        expect(el.querySelector('app-issue-phone-header')).toBeNull();
        expect(el.querySelector('ui-split-pane')?.classList).not.toContain(
            'ui-split-pane--end-only'
        );
        expect(info().section()).toBeNull();
    });

    it('opens Details at the asked section', async () => {
        await render();

        await ask(IssueInfoSection.Description);

        expect(sheetPane()?.classList).toContain('issue-details-sheet');
        expect(sheetPane()?.querySelector('app-issue-info')).not.toBeNull();
        expect(info().section()).toBe(IssueInfoSection.Description);
        expect(tab(IssueInfoSection.Description)?.getAttribute('aria-selected')).toBe('true');
        expect(tab(IssueInfoSection.Properties)?.getAttribute('aria-selected')).toBe('false');
    });

    it('switches the section by its tab', async () => {
        await render();
        await ask(IssueInfoSection.Properties);

        tab(IssueInfoSection.Related)?.click();
        fixture.detectChanges();

        expect(info().section()).toBe(IssueInfoSection.Related);
        expect(tab(IssueInfoSection.Related)?.getAttribute('aria-selected')).toBe('true');
    });

    describe('on the way to another task', () => {
        let params$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
        const paramsOf = (idIssuePublic: string) =>
            convertToParamMap({ idProject: '1', idIssuePublic });
        const goTo = async (idIssuePublic: string): Promise<void> => {
            params$.next(paramsOf(idIssuePublic));
            fixture.detectChanges();
            await fixture.whenStable();
        };

        beforeEach(() => {
            params$ = new BehaviorSubject(paramsOf('5'));
            TestBed.overrideProvider(ActivatedRoute, { useValue: { paramMap: params$ } });
            TestBed.overrideProvider(IssueApi, {
                useValue: {
                    loadOne$: (_: number, idIssuePublic: number) =>
                        of(Fixtures.issue({ idIssue: idIssuePublic * 2, idIssuePublic }))
                }
            });
        });

        it('starts a new feed without the time logged on the old task', async () => {
            await render();
            const track: Track = {
                idTrack: 1,
                idUser: 1,
                idIssue: 10,
                idIssuePublic: 5,
                idProject: 1,
                issueTitle: 'X',
                tracked: 60,
                startAt: null,
                endAt: new Date(),
                note: null
            };
            info().trackAdded.emit(track);
            fixture.detectChanges();
            expect(one(ActivityFeedStub).pendingTrack()).not.toBeNull();

            await goTo('6');
            expect(ActivityFeedStub.created).toBe(2);
            expect(one(ActivityFeedStub).idIssue()).toBe(12);
            expect(one(ActivityFeedStub).pendingTrack()).toBeNull();
        });

        it('closes the Details sheet', async () => {
            await render();
            await ask(IssueInfoSection.Related);
            expect(sheetPane()).not.toBeNull();

            await goTo('6');
            expect(sheetPane()).toBeNull();
        });
    });

    it('hides Development without a run and a PR', async () => {
        await render();
        info().hasDevelopment.set(false);
        await ask(IssueInfoSection.Properties);

        expect(tabs()).toEqual(['properties', 'description', 'related']);
    });

    it('falls back to Properties when Development disappears while open', async () => {
        await render();
        await ask(IssueInfoSection.Development);
        expect(tabs()).toEqual(['properties', 'description', 'development', 'related']);

        info().hasDevelopment.set(false);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(info().section()).toBe(IssueInfoSection.Properties);
        expect(tab(IssueInfoSection.Properties)?.getAttribute('aria-selected')).toBe('true');
    });

    it('passes the actions and the save status of the form to the bar', async () => {
        await render();
        expect(one(PhoneBarStub).actions()).toBe(ACTIONS);

        info().saveStatus.set(UiSaveState.Saved);
        fixture.detectChanges();

        expect(one(PhoneBarStub).saveStatus()).toBe(UiSaveState.Saved);
    });

    it('shows the bar the agent run and opens its development from there', async () => {
        const el = await render();
        const run = Fixtures.agentRun();
        const store = fixture.debugElement.injector.get(AgentRunStore);
        store.run.set(run);
        fixture.detectChanges();

        expect(one(PhoneBarStub).run()).toBe(run);

        const origin = el.querySelector('app-issue-phone-bar') as HTMLElement;
        one(PhoneBarStub).detailsRequested.emit({
            section: IssueInfoSection.Development,
            origin
        });
        fixture.detectChanges();
        await fixture.whenStable();

        expect(info().section()).toBe(IssueInfoSection.Development);
        expect(tab(IssueInfoSection.Development)?.getAttribute('aria-selected')).toBe('true');
    });

    it('shows the header what the form holds, not what was loaded', async () => {
        await render();
        expect(one(PhoneHeaderStub).issue()).toEqual(ISSUE);
        expect(one(PhoneHeaderStub).states()).toEqual([Fixtures.state()]);

        const saved = { ...ISSUE, idState: 2 };
        info().currentIssue.set(saved);
        fixture.detectChanges();

        expect(one(PhoneHeaderStub).issue()).toBe(saved);
    });

    it.each([
        [
            'its button',
            () =>
                document.querySelector<HTMLElement>('[data-testid="issue-details-close"]')?.click()
        ],
        [
            'Escape',
            () =>
                document.body.dispatchEvent(
                    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
                )
        ],
        ['a tap on the backdrop', () => sheetBackdrop()?.click()]
    ])('closes Details by %s and gives the focus back', async (_name, close) => {
        await render();
        const origin = await ask(IssueInfoSection.Properties);
        expect(sheetPane()).not.toBeNull();
        expect(document.activeElement).not.toBe(origin);

        close();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(sheetPane()).toBeNull();
        expect(sheetBackdrop()).toBeNull();
        expect(document.activeElement).toBe(origin);
    });

    it('keeps the form while Details are closed and opened again', async () => {
        await render();
        await ask(IssueInfoSection.Properties);
        document.querySelector<HTMLElement>('[data-testid="issue-details-close"]')?.click();
        fixture.detectChanges();
        await ask(IssueInfoSection.Related);

        expect(IssueInfoStub.created).toBe(1);
    });

    it('keeps the feed instance across 768 px', async () => {
        await render();

        for (const next of [false, true]) {
            isPhone.set(next);
            fixture.detectChanges();
            await fixture.whenStable();
        }

        expect(ActivityFeedStub.created).toBe(1);
    });

    it('closes the sheet when the phone turns wider', async () => {
        const el = await render();
        await ask(IssueInfoSection.Properties);
        expect(sheetPane()).not.toBeNull();

        isPhone.set(false);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(sheetPane()).toBeNull();
        expect(sheetBackdrop()).toBeNull();
        expect(el.querySelector('[uiSplitStart] app-issue-info')).not.toBeNull();
    });

    it('the back link leads to the last view of the tasks', async () => {
        IssueLastViewStorage.save(1, IssueViewMode.KANBAN);
        TestBed.inject(SavedViewStore).setApplied(42);
        await render();

        expect(one(PhoneBarStub).backLink()).toEqual(['/project', 1, 'issue', 'view', 'kanban']);
        expect(one(PhoneBarStub).backQueryParams()).toEqual({ view: 42 });
    });

    it('the back link leads to the table when no view was visited', async () => {
        await render();

        expect(one(PhoneBarStub).backLink()).toEqual(['/project', 1, 'issue', 'view', 'table']);
        expect(one(PhoneBarStub).backQueryParams()).toBeNull();
    });

    it('names the sheet and its sections in words, not in translation keys', async () => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        await render();
        await ask(IssueInfoSection.Properties);

        expect(sheetPane()?.querySelector('h2')?.textContent?.trim()).toBe('Details');
        expect(
            Array.from(sheetPane()?.querySelectorAll('[role="tab"]') ?? []).map(node =>
                node.textContent?.trim()
            )
        ).toEqual(['Properties', 'Description', 'Development', 'Related']);
        expect(
            document
                .querySelector('[data-testid="issue-details-close"]')
                ?.getAttribute('aria-label')
        ).toBe('Close details');
    });

    it('commits a field being edited when another section is chosen', async () => {
        await render();
        await ask(IssueInfoSection.Properties);
        const field = sheetPane()?.querySelector('.info-field') as HTMLInputElement;
        field.focus();
        let isBlurred = false;
        field.addEventListener('blur', () => (isBlurred = true));

        tab(IssueInfoSection.Related)?.click();

        expect(isBlurred).toBe(true);
    });

    it('gives the form made by turning the phone what the old form saved', async () => {
        await render();
        const saved: Issue = { ...ISSUE, idState: 2, updateAt: new Date('2026-12-06T10:00:00Z') };
        info().currentIssue.set(saved);
        fixture.detectChanges();

        isPhone.set(false);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(IssueInfoStub.created).toBe(2);
        expect(info().issue()).toBe(saved);
    });

    it('keeps the way back while the task loads or cannot be loaded', async () => {
        TestBed.resetTestingModule();
        configure('5', NEVER);
        const el = await render();

        expect(el.querySelector('app-issue-phone-header')).toBeNull();
        expect(one(PhoneBarStub).backLink()).toEqual(['/project', 1, 'issue', 'view', 'table']);
    });
});
