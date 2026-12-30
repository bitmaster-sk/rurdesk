import { HttpErrorResponse } from '@angular/common/http';
import { Component, input, output } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, RouterModule, convertToParamMap } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
    IconAlertCircle,
    IconArrowLeft,
    IconReportOff,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { ToastNotificationService } from 'src/app/core/toast-notification.service';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { applyPrintStyles } from 'src/testing/media';
import { ReportFixture } from 'src/testing/report.fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { ReportApi } from '../../api/report.api.service';
import { ReportBlockView } from '../../entity/report-block-view.entity';
import {
    Report,
    ReportDefinition,
    ReportFilterValues,
    ReportOptions
} from '../../model/report.model';
import { ReportPage } from './report.page';
import 'src/styles.scss';

@Component({
    selector: 'app-report-block',
    template: '{{ view().title }}: {{ body() }}',
    standalone: false
})
class BlockStub {
    public readonly view = input.required<ReportBlockView>();
    protected body(): string {
        const { body } = this.view();
        return 'text' in body ? body.text : body.kind;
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
    public readonly changed = output<Report>();
    public readonly left = output<void>();
    public readonly filtersSaved = output<void>();
}

const failure = (status: number, code = '', translateKey?: string) =>
    throwError(() => new HttpErrorResponse({ status, error: { code, message: '', translateKey } }));

describe('ReportPage', () => {
    const api = {
        loadOne$: vi.fn(),
        query$: vi.fn(),
        loadOptions$: vi.fn(),
        updateDefinition$: vi.fn()
    };
    const toast = { showSuccess: vi.fn(), showError: vi.fn() };
    let params: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

    beforeEach(() => {
        vi.resetAllMocks();
        params = new BehaviorSubject(convertToParamMap({ idProject: '3', idReport: '5' }));
        api.loadOne$.mockReturnValue(of(ReportFixture.report()));
        api.query$.mockReturnValue(of(ReportFixture.answer()));
        api.loadOptions$.mockReturnValue(of(ReportFixture.options));
    });

    afterEach(() => page.viewport(1280, 800));

    async function render(filters?: string) {
        await TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), RouterModule, UiModule, TablerIconComponent],
            declarations: [ReportPage, BlockStub, FilterBarStub, ActionsStub],
            providers: [
                provideTablerIcons({ IconAlertCircle, IconArrowLeft, IconReportOff }),
                { provide: ReportApi, useValue: api },
                { provide: ToastNotificationService, useValue: toast },
                {
                    provide: ActivatedRoute,
                    useValue: {
                        paramMap: params,
                        snapshot: { queryParamMap: convertToParamMap(filters ? { filters } : {}) }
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
});
