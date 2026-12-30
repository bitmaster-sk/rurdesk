import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ReportApi } from '../api/report.api.service';
import { ReportCreateService } from './report-create.service';

describe('ReportCreateService', () => {
    it('saves one private report and opens it', () => {
        const response = new Subject<{ idReport: number }>();
        const api = { insert$: vi.fn().mockReturnValue(response) };
        const router = { navigate: vi.fn() };
        TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot()],
            providers: [
                { provide: ReportApi, useValue: api },
                { provide: Router, useValue: router }
            ]
        });
        const service = TestBed.inject(ReportCreateService);

        service.create(3);
        service.create(3);
        expect(service.isBusy()).toBe(true);
        response.next({ idReport: 8 });
        response.complete();

        expect(api.insert$).toHaveBeenCalledTimes(1);
        expect(api.insert$.mock.calls[0][0]).toMatchObject({ idProject: 3, isShared: false });
        expect(router.navigate).toHaveBeenCalledWith(['/project', 3, 'report', 8]);
        expect(service.isBusy()).toBe(false);
    });
});
