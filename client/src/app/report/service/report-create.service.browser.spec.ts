import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportApi } from '../api/report.api.service';
import { CreateReportReq } from '../model/report.model';
import { ReportCreateService } from './report-create.service';

describe('ReportCreateService', () => {
    let response: Subject<{ idReport: number }>;
    const api = { insert$: vi.fn() };
    const router = { navigate: vi.fn() };
    let service: ReportCreateService;

    beforeEach(() => {
        vi.resetAllMocks();
        response = new Subject();
        api.insert$.mockReturnValue(response);
        TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot()],
            providers: [
                { provide: ReportApi, useValue: api },
                { provide: Router, useValue: router }
            ]
        });
        service = TestBed.inject(ReportCreateService);
    });

    it('saves one private report with the common content and opens it', () => {
        service.create(3, 'starter');
        service.create(3, 'starter');
        expect(service.isBusy()).toBe(true);
        response.next({ idReport: 8 });
        response.complete();

        expect(api.insert$).toHaveBeenCalledTimes(1);
        expect(api.insert$.mock.calls[0][0]).toMatchObject({ idProject: 3, isShared: false });
        expect(router.navigate).toHaveBeenCalledWith(['/project', 3, 'report', 8], {});
        const [{ definition }] = api.insert$.mock.calls[0] as [CreateReportReq];
        expect(definition.blocks.length).toBeGreaterThan(0);
        expect(service.isBusy()).toBe(false);
    });

    it('opens an empty report with the panel of the agent', () => {
        service.create(3, 'ai');
        response.next({ idReport: 8 });
        expect(api.insert$.mock.calls[0][0]).toMatchObject({
            definition: { v: 1, filters: [], blocks: [] }
        });
        expect(router.navigate).toHaveBeenCalledWith(['/project', 3, 'report', 8], {
            queryParams: { edit: true, ai: true }
        });
    });

    it('opens an empty report to be edited', () => {
        service.create(3, 'empty');
        response.next({ idReport: 8 });
        expect(api.insert$.mock.calls[0][0]).toMatchObject({
            isShared: false,
            definition: { v: 1, filters: [], blocks: [] }
        });
        expect(router.navigate).toHaveBeenCalledWith(['/project', 3, 'report', 8], {
            queryParams: { edit: true }
        });
    });
});
