import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, RouterModule, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
    IconPlus,
    IconReportAnalytics,
    IconSparkles,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { of, throwError } from 'rxjs';
import { AclStore } from 'src/app/project/store/acl.store';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportApi } from '../../api/report.api.service';
import { ReportSummary } from '../../model/report.model';
import { ReportCreateService } from '../../service/report-create.service';
import { ReportListPage } from './report-list.page';

const report = (over: Partial<ReportSummary>): ReportSummary => ({
    idReport: 1,
    idProject: 3,
    name: 'Weekly',
    description: 'For the team',
    isShared: true,
    createBy: 1,
    createByName: 'Jana',
    updateAt: '2026-12-28T10:00:00Z',
    ...over
});

describe('ReportListPage', () => {
    const canCreateReport = signal(true);
    const api = { load$: vi.fn() };
    const creator = { create: vi.fn(), isBusy: signal(false) };

    beforeEach(() => {
        canCreateReport.set(true);
        vi.clearAllMocks();
        api.load$.mockReturnValue(
            of([report({}), report({ idReport: 2, name: 'Mine', isShared: false })])
        );
    });

    async function setup() {
        await TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), RouterModule, UiModule, TablerIconComponent],
            declarations: [ReportListPage],
            providers: [
                provideRouter([]),
                provideTablerIcons({ IconPlus, IconReportAnalytics, IconSparkles }),
                { provide: ReportApi, useValue: api },
                { provide: ReportCreateService, useValue: creator },
                { provide: AclStore, useValue: { canCreateReport } },
                {
                    provide: ActivatedRoute,
                    useValue: { snapshot: { paramMap: convertToParamMap({ idProject: '3' }) } }
                }
            ]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        const fixture = TestBed.createComponent(ReportListPage);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const all = (id: string) => [
            ...element.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)
        ];
        return { all, one: (id: string) => all(id)[0] };
    }

    it('lists shared and private reports with a link, the description and the author', async () => {
        const { all } = await setup();
        const [shared, own] = all('report-row').map(row => row.textContent);

        expect(api.load$).toHaveBeenCalledWith(3);
        expect(shared).toContain('Weekly');
        expect(shared).toContain('For the team');
        expect(shared).toContain('Shared');
        expect(shared).toContain('Jana');
        expect(own).toContain('Private');
        expect(all('report-open')[1].getAttribute('href')).toBe('/project/3/report/2');
    });

    it('creates an empty report, one with an agent or one with the common content', async () => {
        const { one } = await setup();
        for (const label of ['Empty report', 'New report with AI', 'Common numbers and charts']) {
            one('report-new').querySelector('button')!.click();
            [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
                .find(item => item.textContent.trim() === label)!
                .click();
        }
        expect(creator.create.mock.calls).toEqual([
            [3, 'empty'],
            [3, 'ai'],
            [3, 'starter']
        ]);
    });

    it('offers the agent in an empty list', async () => {
        api.load$.mockReturnValue(of([]));
        const { one } = await setup();
        one('report-empty-ai').querySelector('button')!.click();
        expect(creator.create).toHaveBeenCalledExactlyOnceWith(3, 'ai');
    });

    it('explains an empty list and lets only a member start a report', async () => {
        api.load$.mockReturnValue(of([]));
        canCreateReport.set(false);
        const { all, one } = await setup();

        expect(one('report-empty')).toBeDefined();
        expect(all('report-row')).toEqual([]);
        expect(all('report-new')).toEqual([]);
        expect(all('report-empty-ai')).toEqual([]);
    });

    it('stops loading after a failure', async () => {
        api.load$.mockReturnValue(throwError(() => new Error('offline')));
        const { one } = await setup();
        expect(one('report-list-failed')).toBeDefined();
    });
});
