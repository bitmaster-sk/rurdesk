import { CdkDragDrop, CdkDropList, DragDropModule } from '@angular/cdk/drag-drop';
import { CdkScrollable } from '@angular/cdk/scrolling';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, input, output } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterModule, convertToParamMap } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
    IconAlertCircle,
    IconArrowLeft,
    IconFilter,
    IconPencil,
    IconPlus,
    IconReportAnalytics,
    IconReportOff,
    IconSparkles,
    IconX,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { AgentConversationApi } from 'src/app/agent-dialogue/api/agent-conversation.api.service';
import { AgentConversationAuthor } from 'src/app/agent-dialogue/constants/agent-conversation-author.enum';
import { AgentConversationMessageKind } from 'src/app/agent-dialogue/constants/agent-conversation-message-kind.enum';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { ToastNotificationService } from 'src/app/core/toast-notification.service';
import { SprintApi } from 'src/app/issue/api/sprint.api.service';
import { AclStore } from 'src/app/project/store/acl.store';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { DialogueFixture } from 'src/testing/dialogue.fixture';
import { Fixtures } from 'src/testing/fixtures';
import { applyPrintStyles } from 'src/testing/media';
import { ReportFixture } from 'src/testing/report.fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { ReportApi } from '../../api/report.api.service';
import { ReportBlockView } from '../../entity/report-block-view.entity';
import {
    Report,
    ReportBlock,
    ReportDefinition,
    ReportFilter,
    ReportFilterValues,
    ReportOptions
} from '../../model/report.model';
import { ReportAccessService } from '../../service/report-access.service';
import { ReportAgentStore } from '../../store/report-agent.store';
import { ReportDraftOfferComponent } from '../../components/report-draft-offer/report-draft-offer.component';
import { ReportPage } from './report.page';
import 'src/styles.scss';

@Component({
    selector: 'app-report-block',
    template: '{{ view().title }}: {{ body() }}<ng-content />',
    standalone: false
})
class BlockStub {
    public readonly view = input.required<ReportBlockView>();
    public readonly hasTools = input<boolean>(false);
    protected body(): string {
        const { body } = this.view();
        return 'text' in body ? (body.text ?? body.kind) : body.kind;
    }
}

@Component({ selector: 'app-report-filter-bar', template: '', standalone: false })
class FilterBarStub {
    public readonly definition = input.required<ReportDefinition>();
    public readonly values = input.required<ReportFilterValues>();
    public readonly options = input.required<ReportOptions | null>();
    public readonly haveOptionsFailed = input.required<boolean>();
    public readonly changed = output<unknown>();
    public readonly optionsRetried = output<void>();
}

@Component({ selector: 'app-report-actions', template: '', standalone: false })
class ActionsStub {
    public readonly report = input.required<Report>();
    public readonly hasChosen = input.required<boolean>();
    public readonly isSavingFilters = input<boolean>(false);
    public readonly isStartingEdit = input<boolean>(false);
    public readonly editRequested = output<void>();
    public readonly copyRequested = output<void>();
    public readonly aiRequested = output<void>();
    public readonly changed = output<Report>();
    public readonly left = output<void>();
    public readonly filtersSaved = output<void>();
}

@Component({ selector: 'app-report-block-toolbar', template: '', standalone: false })
class ToolbarStub {
    public readonly name = input.required<string>();
    public readonly width = input.required<number>();
    public readonly widths = input.required<number[]>();
    public readonly isFirst = input.required<boolean>();
    public readonly isLast = input.required<boolean>();
    public readonly canDrag = input.required<boolean>();
    public readonly isDisabled = input<boolean>(false);
    public readonly edited = output<void>();
    public readonly moved = output<number>();
    public readonly resized = output<number>();
    public readonly deleted = output<void>();
}

@Component({ selector: 'app-report-block-dialog', template: '', standalone: false })
class BlockDialogStub {
    public readonly block = input.required<ReportBlock>();
    public readonly isNew = input.required<boolean>();
    public readonly idReport = input.required<number>();
    public readonly definition = input.required<ReportDefinition>();
    public readonly chosen = input.required<ReportFilterValues>();
    public readonly catalog = input.required<unknown>();
    public readonly options = input.required<ReportOptions | null>();
    public readonly haveOptionsFailed = input.required<boolean>();
    public readonly applied = output<ReportBlock>();
    public readonly closed = output<void>();
    public readonly optionsRetried = output<void>();
}

@Component({ selector: 'app-report-filters-dialog', template: '', standalone: false })
class FiltersDialogStub {
    public readonly definition = input.required<ReportDefinition>();
    public readonly catalog = input.required<unknown>();
    public readonly options = input.required<ReportOptions | null>();
    public readonly haveOptionsFailed = input.required<boolean>();
    public readonly applied = output<ReportFilter[]>();
    public readonly closed = output<void>();
    public readonly optionsRetried = output<void>();
}

@Component({ selector: 'app-report-conflict-dialog', template: '', standalone: false })
class ConflictDialogStub {
    public readonly isGone = input.required<boolean>();
    public readonly canCopy = input.required<boolean>();
    public readonly overwritten = output<void>();
    public readonly copied = output<void>();
    public readonly closed = output<void>();
}

@Component({ selector: 'app-report-copy-dialog', template: '', standalone: false })
class CopyDialogStub {
    public readonly report = input.required<Report>();
    public readonly definition = input.required<ReportDefinition>();
    public readonly copied = output<Report>();
    public readonly closed = output<void>();
}

@Component({ selector: 'app-report-agent-panel', template: '', standalone: false })
class AgentPanelStub {
    public readonly idProject = input.required<number>();
}

const failure = (status: number, code = '', translateKey?: string) =>
    throwError(() => new HttpErrorResponse({ status, error: { code, message: '', translateKey } }));

describe('ReportPage', () => {
    const api = {
        loadOne$: vi.fn(),
        query$: vi.fn(),
        loadOptions$: vi.fn(),
        updateDefinition$: vi.fn(),
        loadCatalog$: vi.fn()
    };
    const dialogueApi = {
        loadByReport$: vi.fn(),
        loadOne$: vi.fn(),
        loadMessages$: vi.fn(),
        insertMessage$: vi.fn(),
        settleDraft$: vi.fn()
    };
    let notices: ReturnType<typeof DialogueFixture.notices>;
    const canManage = vi.fn();
    const toast = { showSuccess: vi.fn(), showError: vi.fn() };
    let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

    beforeEach(() => {
        vi.resetAllMocks();
        params = new BehaviorSubject(convertToParamMap({ idProject: '3', idReport: '5' }));
        api.loadOne$.mockReturnValue(of(ReportFixture.report()));
        api.query$.mockReturnValue(of(ReportFixture.answer()));
        api.loadOptions$.mockReturnValue(of(ReportFixture.options));
        api.loadCatalog$.mockReturnValue(of(ReportFixture.catalog));
        canManage.mockReturnValue(true);
        notices = DialogueFixture.notices();
        dialogueApi.loadByReport$.mockReturnValue(of(null));
        dialogueApi.loadOne$.mockReturnValue(of(DialogueFixture.detail({ idReport: 5 })));
        dialogueApi.loadMessages$.mockReturnValue(of([]));
        dialogueApi.settleDraft$.mockReturnValue(of(undefined));
    });

    afterEach(() => page.viewport(1280, 800));

    async function render(filters?: string, edit?: string, ai?: string) {
        const query = { ...(filters && { filters }), ...(edit && { edit }), ...(ai && { ai }) };
        await TestBed.configureTestingModule({
            imports: [
                TranslateModule.forRoot(),
                RouterModule,
                DragDropModule,
                UiModule,
                TablerIconComponent
            ],
            declarations: [
                ReportPage,
                BlockStub,
                FilterBarStub,
                ActionsStub,
                ToolbarStub,
                BlockDialogStub,
                FiltersDialogStub,
                ConflictDialogStub,
                CopyDialogStub,
                AgentPanelStub,
                ReportDraftOfferComponent
            ],
            providers: [
                provideTablerIcons({
                    IconAlertCircle,
                    IconArrowLeft,
                    IconFilter,
                    IconPencil,
                    IconPlus,
                    IconReportAnalytics,
                    IconReportOff,
                    IconSparkles,
                    IconX
                }),
                { provide: ReportApi, useValue: api },
                { provide: SprintApi, useValue: { loadByProject$: () => of([]) } },
                { provide: ReportAccessService, useValue: { canManage } },
                { provide: AclStore, useValue: { canCreateReport: () => true } },
                { provide: AgentConversationApi, useValue: dialogueApi },
                { provide: NoticeService, useValue: notices },
                {
                    provide: AuthStore,
                    useValue: { getUser: () => Fixtures.user({ idUser: 1 }) }
                },
                { provide: ToastNotificationService, useValue: toast },
                {
                    provide: ActivatedRoute,
                    useValue: {
                        paramMap: params,
                        snapshot: { queryParamMap: convertToParamMap(query) }
                    }
                }
            ]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        const fixture = TestBed.createComponent(ReportPage);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const find = (id: string) => element.querySelector<HTMLElement>(`[data-testid="${id}"]`);
        const child = <T>(selector: string) =>
            fixture.debugElement.query(node => (node.nativeNode as Element).matches?.(selector))
                .componentInstance as T;
        const click = (id: string) => {
            find(id)!.querySelector('button')!.click();
            fixture.detectChanges();
        };
        return { fixture, element, navigate, find, child, click };
    }

    const blocks = (element: HTMLElement) => [
        ...element.querySelectorAll<HTMLElement>('app-report-block')
    ];

    it('shows the way back to the list in the muted text color', async () => {
        const { element, find } = await render();
        const muted = document.createElement('span');
        muted.className = 'ui-color-text-muted';
        element.append(muted);

        const back = getComputedStyle(find('report-back')!);

        expect(back.color).toBe(getComputedStyle(muted).color);
        expect(back.textDecorationLine).toBe('none');
    });

    it('shows the report with one request for its data', async () => {
        const { element, find } = await render();

        expect(find('report-name')!.textContent).toContain('Weekly');
        expect(element.textContent).toContain('For the team');
        expect(blocks(element).map(block => block.textContent.trim())).toEqual([
            'Open tasks: 4',
            'New tasks: 7'
        ]);
        expect(api.query$).toHaveBeenCalledTimes(1);
    });

    it('puts blocks next to each other by their width and under each other on a phone', async () => {
        const { element } = await render();
        const boxes = () => blocks(element).map(block => block.getBoundingClientRect());

        const [first, second] = boxes();
        expect(first.top).toBe(second.top);
        expect(second.width / first.width).toBeCloseTo(2, 1);

        await page.viewport(390, 800);
        const [upper, lower] = boxes();
        expect(lower.top).toBeGreaterThanOrEqual(upper.bottom);
        expect(lower.width).toBe(upper.width);
    });

    it('explains a missing report', async () => {
        api.loadOne$.mockReturnValue(failure(404));
        const { find } = await render();
        expect(find('report-missing')).not.toBeNull();
        expect(find('report-name')).toBeNull();
    });

    it('offers another try to a report that did not load', async () => {
        api.loadOne$.mockReturnValueOnce(failure(500));
        const { find, click } = await render();
        click('report-retry');
        expect(find('report-name')).not.toBeNull();
    });

    it('offers another try to a busy server', async () => {
        api.query$.mockReturnValueOnce(failure(503, 'REPORT_BUSY', 'error.report_busy'));
        const { element, click, find } = await render();
        expect(element.textContent).toContain(en.error.report_busy);

        click('report-retry');
        expect(find('report-retry')).toBeNull();
        expect(blocks(element)).toHaveLength(2);
    });

    it('returns from refused filters to the defaults', async () => {
        api.query$.mockReturnValueOnce(failure(400, 'REPORT_DEFINITION_INVALID'));
        const { element, click, navigate } = await render('{"people":"x"}');
        expect(element.textContent).toContain(en.REPORT.FILTER.REJECTED);

        click('report-reset');
        expect(blocks(element)).toHaveLength(2);
        expect(navigate.mock.lastCall![1]).toMatchObject({ queryParams: { filters: null } });
    });

    it('writes a changed filter to the address without a new step in the history', async () => {
        const { fixture, child, navigate } = await render();
        child<FilterBarStub>('app-report-filter-bar').changed.emit({ id: 'people', value: [2] });
        fixture.detectChanges();

        expect(navigate).toHaveBeenCalledTimes(1);
        expect(navigate.mock.calls[0][1]).toMatchObject({
            queryParams: { filters: '{"people":[2]}' },
            replaceUrl: true
        });
        expect(child<FilterBarStub>('app-report-filter-bar').values()).toEqual({
            period: { within: '30d' },
            people: [2]
        });
        expect(child<ActionsStub>('app-report-actions').hasChosen()).toBe(true);
        expect(api.updateDefinition$).not.toHaveBeenCalled();
    });

    it('restores the filters of the address', async () => {
        const { child, navigate } = await render('{"period":null}');
        expect(child<FilterBarStub>('app-report-filter-bar').values()).toEqual({
            period: null,
            people: null
        });
        expect(navigate).not.toHaveBeenCalled();
    });

    it('clears the address after the filters are saved', async () => {
        const { child, navigate } = await render('{"people":[2]}');
        api.updateDefinition$.mockImplementation((_: Report, definition: ReportDefinition) =>
            of(ReportFixture.report({ definition }))
        );
        child<ActionsStub>('app-report-actions').filtersSaved.emit();
        expect(navigate.mock.lastCall![1]).toMatchObject({ queryParams: { filters: null } });
    });

    it('goes to the list when the report is left', async () => {
        const { child, navigate } = await render();
        child<ActionsStub>('app-report-actions').left.emit();
        expect(navigate).toHaveBeenCalledWith(['/project', 3, 'report']);
    });

    it('opens another report in the same page', async () => {
        const { fixture } = await render();
        params.next(convertToParamMap({ idProject: '3', idReport: '6' }));
        fixture.detectChanges();
        expect(api.loadOne$.mock.calls).toEqual([[5], [6]]);
    });

    it('sums the filters up in words for the printer only', async () => {
        const { find } = await render('{"people":[1,9]}');
        const summary = find('report-print-summary')!;

        expect([...summary.querySelectorAll('dt, dd')].map(node => node.textContent)).toEqual([
            'Created:',
            'Last 30 days',
            'Assignee:',
            'Jana, Unknown user'
        ]);
        expect(getComputedStyle(summary).display).toBe('none');
        expect(find('report-loaded-at')!.textContent).toContain('Data from');
    });

    it('prints the summary in place of the controls, with the blocks side by side', async () => {
        const { element, find } = await render();
        await page.viewport(700, 800);
        const restore = applyPrintStyles();
        try {
            expect(find('report-print-summary')!.checkVisibility()).toBe(true);
            for (const selector of ['app-report-actions', 'app-report-filter-bar', 'header a']) {
                expect(element.querySelector(selector)!.checkVisibility()).toBe(false);
            }
        } finally {
            restore();
        }
    });

    it('keeps the filters in the address when somebody else changed the defaults', async () => {
        const { child, navigate } = await render();
        const { definition } = ReportFixture.report();
        const filters = definition.filters.map(filter =>
            filter.id === 'period' ? { ...filter, default: { within: '90d' } } : filter
        );
        child<ActionsStub>('app-report-actions').changed.emit(
            ReportFixture.report({ definition: { ...definition, filters } })
        );
        expect(navigate.mock.lastCall?.[1]).toMatchObject({
            queryParams: { filters: '{"period":{"within":"30d"}}' }
        });
    });

    it('tells that the filters were not saved and keeps them', async () => {
        const { child } = await render('{"people":[2]}');
        api.updateDefinition$.mockReturnValue(failure(500, 'INTERNAL', 'error.internal'));
        child<ActionsStub>('app-report-actions').filtersSaved.emit();

        expect(toast.showError).toHaveBeenCalledWith('error.internal');
        expect(toast.showSuccess).not.toHaveBeenCalled();
        expect(child<ActionsStub>('app-report-actions').hasChosen()).toBe(true);
    });

    describe('while it is edited', () => {
        const edit = async (filters?: string) => {
            const page = await render(filters, 'true');
            page.fixture.detectChanges();
            const has = (selector: string) => page.element.querySelector(selector) !== null;
            const toolbar = (index: number) =>
                page.fixture.debugElement.queryAll(By.directive(ToolbarStub))[index]
                    .componentInstance as ToolbarStub;
            const refresh = () => page.fixture.detectChanges();
            const dialogButton = (id: string) => {
                document.querySelector<HTMLElement>(`[data-testid="${id}"] button`)!.click();
                refresh();
            };
            const widen = () => {
                toolbar(0).resized.emit(12);
                refresh();
            };
            const isDisabled = (id: string) => page.find(id)!.querySelector('button')!.disabled;
            const leave = () => {
                const answers: boolean[] = [];
                page.fixture.componentInstance.confirmLeave$().subscribe(is => answers.push(is));
                refresh();
                return answers;
            };
            return { ...page, has, toolbar, refresh, dialogButton, widen, isDisabled, leave };
        };
        const titles = (element: HTMLElement) =>
            blocks(element).map(block => block.textContent.split(':')[0]);

        afterEach(() => {
            TestBed.resetTestingModule();
            document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        });

        it('replaces the actions of the report and keeps the mode in the address', async () => {
            const { fixture, child, has, find, navigate } = await render().then(shown => ({
                ...shown,
                has: (selector: string) => shown.element.querySelector(selector) !== null
            }));
            expect(find('report-edit-bar')).toBeNull();
            child<ActionsStub>('app-report-actions').editRequested.emit();
            fixture.detectChanges();

            expect(find('report-edit-bar')).not.toBeNull();
            expect(has('app-report-actions')).toBe(false);
            expect(navigate.mock.lastCall![1]).toMatchObject({
                queryParams: { edit: true },
                replaceUrl: true
            });
        });

        it('starts from the address only for who may change the report', async () => {
            canManage.mockReturnValue(false);
            const { find } = await edit();
            expect(find('report-edit-bar')).toBeNull();
            expect(api.loadCatalog$).not.toHaveBeenCalled();
        });

        it('starts from the address', async () => {
            expect((await edit()).find('report-edit-bar')).not.toBeNull();
        });

        it('offers another try when the catalog did not load', async () => {
            api.loadCatalog$.mockReturnValueOnce(failure(500));
            const { find, click } = await edit();
            expect(find('report-edit-bar')).toBeNull();
            click('report-edit-retry');
            expect(find('report-edit-bar')).not.toBeNull();
        });

        it('marks unsaved changes and forgets them once they are taken back', async () => {
            const { find, widen, toolbar, refresh, isDisabled } = await edit();
            expect(find('report-unsaved')).toBeNull();
            expect(isDisabled('report-save')).toBe(true);
            widen();
            expect(find('report-unsaved')).not.toBeNull();
            expect(isDisabled('report-save')).toBe(false);
            toolbar(0).resized.emit(4);
            refresh();
            expect(find('report-unsaved')).toBeNull();
        });

        it('moves, resizes and deletes blocks', async () => {
            const { element, toolbar, refresh } = await edit();
            expect([toolbar(0).isFirst(), toolbar(0).isLast()]).toEqual([true, false]);
            toolbar(0).moved.emit(1);
            refresh();
            expect(titles(element)).toEqual(['New tasks', 'Open tasks']);
            toolbar(0).resized.emit(3);
            refresh();
            expect(blocks(element)[0].style.getPropertyValue('--report-width')).toBe('3');
            toolbar(1).deleted.emit();
            refresh();
            expect(titles(element)).toEqual(['New tasks']);
        });

        it('takes a dropped block the same way, and scrolls while one is dragged', async () => {
            const { fixture, element, refresh } = await edit();
            const grid = fixture.debugElement.query(By.directive(CdkDropList));
            const list = grid.injector.get(CdkDropList);
            expect(list.orientation).toBe('mixed');
            expect(list.disabled).toBe(false);
            expect(fixture.debugElement.injector.get(CdkScrollable, null)).not.toBeNull();

            const drop: Partial<CdkDragDrop<unknown>> = { previousIndex: 1, currentIndex: 0 };
            list.dropped.emit(drop as CdkDragDrop<unknown>);
            refresh();
            expect(titles(element)).toEqual(['New tasks', 'Open tasks']);
        });

        it('drags nothing on a phone and outside the edit', async () => {
            const outside = await render();
            const listOf = (fixture: typeof outside.fixture) =>
                fixture.debugElement.query(By.directive(CdkDropList)).injector.get(CdkDropList);
            expect(listOf(outside.fixture).disabled).toBe(true);
            TestBed.resetTestingModule();

            await page.viewport(390, 800);
            const phone = await edit();
            expect(listOf(phone.fixture).disabled).toBe(true);
            expect(phone.toolbar(0).canDrag()).toBe(false);
        });

        it('hides the controls from the printer', async () => {
            const { element } = await edit();
            const restore = applyPrintStyles();
            try {
                for (const selector of [
                    'app-report-block-toolbar',
                    '[data-testid="report-edit-bar"]'
                ]) {
                    expect(element.querySelector(selector)!.checkVisibility()).toBe(false);
                }
            } finally {
                restore();
            }
        });

        it('adds a block and computes the report after the dialog is closed', async () => {
            const { element, child, click, has, refresh } = await edit();
            click('report-add-block');
            const dialog = child<BlockDialogStub>('app-report-block-dialog');
            expect(dialog.isNew()).toBe(true);
            expect(api.query$).toHaveBeenCalledTimes(1);

            dialog.applied.emit({ ...dialog.block(), title: 'By status' });
            refresh();
            expect(has('app-report-block-dialog')).toBe(false);
            expect(titles(element)).toEqual(['Open tasks', 'New tasks', 'By status']);
            expect(api.query$).toHaveBeenCalledTimes(2);
        });

        it('opens a block of the report', async () => {
            const { child, toolbar, refresh } = await edit();
            toolbar(1).edited.emit();
            refresh();
            const dialog = child<BlockDialogStub>('app-report-block-dialog');
            expect(dialog.block().id).toBe('new');
            expect(dialog.isNew()).toBe(false);
        });

        it('takes at most as many blocks as the catalog allows', async () => {
            const { definition } = ReportFixture.report();
            const many = Array.from({ length: 24 }, (_, index) => ({
                ...definition.blocks[0],
                id: `b${index}`
            }));
            api.loadOne$.mockReturnValue(
                of(ReportFixture.report({ definition: { ...definition, blocks: many } }))
            );
            expect((await edit()).isDisabled('report-add-block')).toBe(true);
        });

        it('changes the filters and asks for data with them', async () => {
            const { child, click, refresh } = await edit();
            click('report-edit-filters');
            const { definition } = ReportFixture.report();
            child<FiltersDialogStub>('app-report-filters-dialog').applied.emit([
                definition.filters[0]
            ]);
            refresh();
            const bar = child<FilterBarStub>('app-report-filter-bar');
            expect(bar.definition().filters.map(({ id }) => id)).toEqual(['period']);
            expect(api.query$).toHaveBeenCalledTimes(2);
        });

        it('waits for the data of a block and can go on without them', async () => {
            api.query$.mockReturnValueOnce(new Subject());
            const { element, find } = await edit();
            expect(blocks(element)[0].textContent).toContain('loading');
            expect(find('report-add-block')).not.toBeNull();
        });

        it('can be edited after the first data did not come', async () => {
            api.query$.mockReturnValueOnce(failure(503, 'REPORT_BUSY', 'error.report_busy'));
            const { element, find } = await edit();
            expect(blocks(element)[0].textContent).toContain(en.REPORT.BLOCK.NO_RESULT);
            expect(find('report-retry')).not.toBeNull();
        });

        it('invites to fill an empty report', async () => {
            const { definition } = ReportFixture.report();
            const empty = ReportFixture.report({ definition: { ...definition, blocks: [] } });
            api.loadOne$.mockReturnValue(of(empty));
            const { find, click, has } = await render().then(shown => ({
                ...shown,
                has: (selector: string) => shown.element.querySelector(selector) !== null
            }));
            click('report-empty-edit');
            click('report-empty-add');
            expect(find('report-no-blocks')).not.toBeNull();
            expect(has('app-report-block-dialog')).toBe(true);
        });

        it('offers no edit of an empty report to who may not change it', async () => {
            canManage.mockReturnValue(false);
            const { definition } = ReportFixture.report();
            api.loadOne$.mockReturnValue(
                of(ReportFixture.report({ definition: { ...definition, blocks: [] } }))
            );
            const { find } = await render();
            expect(find('report-no-blocks')).not.toBeNull();
            expect(find('report-empty-edit')).toBeNull();
        });

        describe('leave', () => {
            it('does not ask without changes', async () => {
                const { leave, fixture } = await edit();
                expect(leave()).toEqual([true]);
                const unload = new Event('beforeunload', { cancelable: true });
                window.dispatchEvent(unload);
                fixture.detectChanges();
                expect(unload.defaultPrevented).toBe(false);
            });

            it('asks with changes and stays on request', async () => {
                const { leave, widen, dialogButton, find } = await edit();
                widen();
                const stay = leave();
                expect(stay).toEqual([]);
                dialogButton('report-leave-stay');
                expect(stay).toEqual([false]);
                expect(find('report-unsaved')).not.toBeNull();

                const go = leave();
                dialogButton('report-leave-discard');
                expect(go).toEqual([true]);

                const unload = new Event('beforeunload', { cancelable: true });
                window.dispatchEvent(unload);
                expect(unload.defaultPrevented).toBe(true);
            });

            it('takes an open dialog for a change', async () => {
                const { leave, click } = await edit();
                click('report-add-block');
                expect(leave()).toEqual([]);
            });

            it('does not ask because of a chosen filter', async () => {
                const { leave, child, refresh } = await edit();
                child<FilterBarStub>('app-report-filter-bar').changed.emit({
                    id: 'people',
                    value: [2]
                });
                refresh();
                expect(leave()).toEqual([true]);
            });
        });

        it('asks before a cancel drops changes', async () => {
            const { click, widen, dialogButton, find, navigate } = await edit();
            widen();
            click('report-cancel');
            dialogButton('report-leave-stay');
            expect(find('report-edit-bar')).not.toBeNull();

            click('report-cancel');
            dialogButton('report-leave-discard');
            expect(find('report-edit-bar')).toBeNull();
            expect(navigate.mock.lastCall![1]).toMatchObject({ queryParams: { edit: null } });
        });

        it('cancels at once without changes', async () => {
            const { click, find } = await edit();
            click('report-cancel');
            expect(find('report-edit-bar')).toBeNull();
        });

        describe('save', () => {
            const saved = (_: Report, definition: ReportDefinition) =>
                of(ReportFixture.report({ definition }));

            it('ends the edit and cleans the address', async () => {
                api.updateDefinition$.mockImplementation(saved);
                const { click, widen, find, navigate } = await edit();
                widen();
                click('report-save');
                expect(find('report-edit-bar')).toBeNull();
                expect(toast.showSuccess).toHaveBeenCalledWith('REPORT.EDIT.SAVED');
                expect(navigate.mock.lastCall![1]).toMatchObject({
                    queryParams: { edit: null, filters: null }
                });
            });

            it('turns the changes off while it runs', async () => {
                api.updateDefinition$.mockReturnValue(new Subject());
                const { click, widen, isDisabled, toolbar } = await edit();
                widen();
                click('report-save');
                for (const id of ['report-add-block', 'report-edit-filters', 'report-cancel']) {
                    expect(isDisabled(id)).toBe(true);
                }
                expect(toolbar(0).isDisabled()).toBe(true);
            });

            it('lets the user go when it finishes while they are asked about leaving', async () => {
                const answer = new Subject<Report>();
                api.updateDefinition$.mockReturnValue(answer);
                const { click, widen, leave, refresh, navigate } = await edit();
                widen();
                click('report-save');
                const answers = leave();
                navigate.mockClear();
                answer.next(ReportFixture.report());
                refresh();
                expect(answers).toEqual([true]);
                expect(navigate).not.toHaveBeenCalled();
                expect(document.querySelector('[data-testid="report-leave-stay"]')).toBeNull();
            });

            it('says why it failed and keeps the changes', async () => {
                api.updateDefinition$.mockReturnValue(failure(400, 'X', 'error.internal'));
                const { click, widen, find } = await edit();
                widen();
                click('report-save');
                expect(toast.showError).toHaveBeenCalledWith('error.internal');
                expect(find('report-unsaved')).not.toBeNull();
            });

            const conflict = async () => {
                const { definition } = ReportFixture.report();
                const theirs = ReportFixture.report({
                    updateAt: '2026-12-29T09:00:00Z',
                    definition: { ...definition, blocks: [definition.blocks[1]] }
                });
                api.updateDefinition$.mockReturnValueOnce(failure(409, 'REPORT_CHANGED'));
                const shown = await edit('{"people":[2]}');
                api.loadOne$.mockReturnValue(of(theirs));
                shown.widen();
                shown.click('report-save');
                const dialog = () => shown.child<ConflictDialogStub>('app-report-conflict-dialog');
                return { ...shown, dialog, theirs };
            };

            it('overwrites a changed report on request', async () => {
                const { dialog, theirs, find, has, refresh } = await conflict();
                expect(dialog().isGone()).toBe(false);
                api.updateDefinition$.mockImplementation(saved);
                dialog().overwritten.emit();
                refresh();
                expect((api.updateDefinition$.mock.lastCall![0] as Report).updateAt).toBe(
                    theirs.updateAt
                );
                expect(has('app-report-conflict-dialog')).toBe(false);
                expect(find('report-edit-bar')).toBeNull();
            });

            it('asks again after another change', async () => {
                const { dialog, refresh, has } = await conflict();
                api.updateDefinition$.mockReturnValueOnce(failure(409, 'REPORT_CHANGED'));
                dialog().overwritten.emit();
                refresh();
                expect(has('app-report-conflict-dialog')).toBe(true);
            });

            it('goes on with the edit', async () => {
                const { dialog, refresh, has, find } = await conflict();
                dialog().closed.emit();
                refresh();
                expect(has('app-report-conflict-dialog')).toBe(false);
                expect(find('report-unsaved')).not.toBeNull();
            });

            it('saves the changes as a copy and leaves without a question', async () => {
                const { dialog, refresh, child, navigate, leave } = await conflict();
                dialog().copied.emit();
                refresh();
                const copy = child<CopyDialogStub>('app-report-copy-dialog');
                expect(copy.definition().blocks[0].w).toBe(12);

                copy.copied.emit(ReportFixture.report({ idReport: 9 }));
                refresh();
                expect(navigate).toHaveBeenLastCalledWith(['/project', 3, 'report', 9], {
                    queryParams: { filters: '{"people":[2]}' }
                });
                expect(leave()).toEqual([true]);
            });

            it('takes a copy for the answer to a question about leaving', async () => {
                const { dialog, refresh, child, leave } = await conflict();
                const stay = () => document.querySelector('[data-testid="report-leave-stay"]');
                const answers = leave();
                expect(stay()).not.toBeNull();
                dialog().copied.emit();
                refresh();
                child<CopyDialogStub>('app-report-copy-dialog').copied.emit(
                    ReportFixture.report({ idReport: 9 })
                );
                refresh();
                expect(stay()).toBeNull();
                expect(answers).toEqual([false]);
            });

            it('cannot overwrite a report that is gone', async () => {
                api.updateDefinition$.mockReturnValue(failure(404));
                const { click, widen, child, find } = await edit();
                widen();
                click('report-save');
                const dialog = child<ConflictDialogStub>('app-report-conflict-dialog');
                expect(dialog.isGone()).toBe(true);
                expect(find('report-unsaved')).not.toBeNull();
            });
        });
    });

    describe('with an agent', () => {
        const draft = () => {
            const { definition } = ReportFixture.report();
            return {
                ...definition,
                blocks: [{ ...definition.blocks[0], title: 'From the agent' }]
            };
        };
        const drafted = (idMessage = 11) =>
            DialogueFixture.message({
                idMessage,
                author: AgentConversationAuthor.Agent,
                kind: AgentConversationMessageKind.ReportDraft,
                idTask: 9,
                definition: draft()
            });
        const withDialogue = async (edit?: string, ai?: string) => {
            dialogueApi.loadByReport$.mockReturnValue(
                of(DialogueFixture.conversation({ idReport: 5 }))
            );
            const shown = await render(undefined, edit, ai);
            const agent = shown.fixture.debugElement.injector.get(ReportAgentStore);
            const refresh = () => shown.fixture.detectChanges();
            const send = () => {
                dialogueApi.insertMessage$.mockReturnValue(
                    of(DialogueFixture.message({ idMessage: 20, definition: draft() }))
                );
                dialogueApi.loadOne$.mockReturnValue(
                    of(DialogueFixture.detail({ idReport: 5 }, DialogueFixture.QUEUED))
                );
                agent.send('Add a chart');
                refresh();
            };
            const answer = () => {
                notices.agentConversation$.next({
                    action: NoticeAction.Create,
                    payload: { ...drafted(21), ...DialogueFixture.state() }
                });
                refresh();
            };
            const isDisabled = (id: string) => shown.find(id)!.querySelector('button')!.disabled;
            return { ...shown, agent, refresh, send, answer, isDisabled };
        };

        it('opens the panel from the address', async () => {
            const { agent, find } = await withDialogue('true', 'true');
            expect(agent.isOpen()).toBe(true);
            expect(find('report-edit-bar')).not.toBeNull();
        });

        it('stays readable beside the panel in a narrow window', async () => {
            await page.viewport(820, 1100);
            const { element, agent, refresh } = await withDialogue('true', 'true');
            // The width of the unfolded side menu.
            element.style.display = 'block';
            element.style.marginLeft = '12rem';
            const boxes = () => blocks(element).map(block => block.getBoundingClientRect());

            const [upper, lower] = boxes();
            expect(lower.top).toBeGreaterThanOrEqual(upper.bottom);
            expect(upper.width).toBeGreaterThan(250);

            agent.isOpen.set(false);
            refresh();
            expect(boxes()[0].top).toBe(boxes()[1].top);
        });

        it('keeps the columns beside the panel in a wide window', async () => {
            await page.viewport(1440, 900);
            const { element } = await withDialogue('true', 'true');
            const [first, second] = blocks(element).map(block => block.getBoundingClientRect());

            expect(first.top).toBe(second.top);
        });

        it('has no panel for who may not change the report', async () => {
            canManage.mockReturnValue(false);
            const { agent, element } = await withDialogue('true', 'true');
            expect(agent.isOpen()).toBe(false);
            expect(element.querySelector('app-report-agent-panel')).toBeNull();
        });

        it('opens and closes the panel in the edit and keeps it in the address', async () => {
            const { agent, click, navigate, refresh } = await withDialogue('true');
            click('report-ai');
            expect(agent.isOpen()).toBe(true);
            expect(navigate.mock.lastCall![1]).toMatchObject({
                queryParams: { edit: true, ai: true },
                replaceUrl: true
            });

            agent.isOpen.set(false);
            refresh();
            click('report-ai');
            click('report-ai');
            expect(agent.isOpen()).toBe(false);
        });

        it('starts the edit with the panel from the actions of the report', async () => {
            const { agent, child, refresh, find } = await withDialogue();
            child<ActionsStub>('app-report-actions').aiRequested.emit();
            refresh();
            expect(agent.isOpen()).toBe(true);
            expect(find('report-edit-bar')).not.toBeNull();
        });

        it('turns the changes off during a turn, but not the filters', async () => {
            const { send, answer, isDisabled, element, child, refresh, find } =
                await withDialogue('true');
            send();
            const controls = ['report-add-block', 'report-edit-filters', 'report-cancel'];
            for (const id of [...controls, 'report-save']) {
                expect(isDisabled(id)).toBe(true);
            }
            expect(child<ToolbarStub>('app-report-block-toolbar').isDisabled()).toBe(true);
            expect(find('report-locked')!.textContent).toContain(en.REPORT.AI.LOCKED);
            child<FilterBarStub>('app-report-filter-bar').changed.emit({
                id: 'people',
                value: [2]
            });
            refresh();
            expect(child<FilterBarStub>('app-report-filter-bar').values()).toMatchObject({
                people: [2]
            });

            answer();
            for (const id of [...controls, 'report-save']) {
                expect(isDisabled(id)).toBe(false);
            }
            expect(find('report-locked')).toBeNull();
            expect(find('report-unsaved')).not.toBeNull();
            expect(blocks(element).map(block => block.textContent.split(':')[0])).toEqual([
                'From the agent'
            ]);
        });

        it('sends nothing while a dialog is open or the report is being changed', async () => {
            const { agent, click, child, refresh } = await withDialogue('true');
            expect(agent.canSend()).toBe(true);
            click('report-add-block');
            expect(agent.canSend()).toBe(false);
            child<BlockDialogStub>('app-report-block-dialog').closed.emit();
            refresh();
            expect(agent.canSend()).toBe(true);
        });

        it('settles the draft with a save', async () => {
            api.updateDefinition$.mockImplementation((_: Report, definition: ReportDefinition) =>
                of(ReportFixture.report({ definition }))
            );
            const { send, answer, click } = await withDialogue('true');
            send();
            answer();
            expect(dialogueApi.settleDraft$).not.toHaveBeenCalled();
            click('report-save');
            expect(dialogueApi.settleDraft$).toHaveBeenCalledTimes(1);
        });

        it('settles the draft when the edit is cancelled', async () => {
            const { send, answer, click, refresh } = await withDialogue('true');
            send();
            answer();
            click('report-cancel');
            document
                .querySelector<HTMLElement>('[data-testid="report-leave-discard"] button')!
                .click();
            refresh();
            expect(dialogueApi.settleDraft$).toHaveBeenCalledTimes(1);
        });

        it('offers an unfinished draft above the report, or in the open panel', async () => {
            dialogueApi.loadMessages$.mockReturnValue(
                of([DialogueFixture.message({ definition: draft() }), drafted()])
            );
            const { agent, find, click, refresh } = await withDialogue();
            expect(find('report-draft-offer')).not.toBeNull();
            agent.isOpen.set(true);
            refresh();
            expect(find('report-draft-offer')).toBeNull();
            agent.isOpen.set(false);
            refresh();

            click('report-draft-use');
            expect(find('report-draft-offer')).toBeNull();
            expect(find('report-unsaved')).not.toBeNull();
        });

        it('makes room for the panel on a wide screen only', async () => {
            const { find } = await withDialogue('true', 'true');
            const room = () => parseFloat(getComputedStyle(find('report-page')!).paddingRight);
            const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
            expect(room()).toBe(34 * rem);

            const restore = applyPrintStyles();
            try {
                expect(room()).toBe(0);
            } finally {
                restore();
            }
            await page.viewport(390, 800);
            expect(room()).toBe(0);
        });
    });

    it('copies the saved report with the chosen filters', async () => {
        const { child, fixture, navigate } = await render('{"people":[2]}');
        child<ActionsStub>('app-report-actions').copyRequested.emit();
        fixture.detectChanges();
        const dialog = child<CopyDialogStub>('app-report-copy-dialog');
        expect(dialog.definition()).toEqual(ReportFixture.report().definition);
        dialog.copied.emit(ReportFixture.report({ idReport: 9 }));
        expect(navigate).toHaveBeenLastCalledWith(['/project', 3, 'report', 9], {
            queryParams: { filters: '{"people":[2]}' }
        });
    });
});
