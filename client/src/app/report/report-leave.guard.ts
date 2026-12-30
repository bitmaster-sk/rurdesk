import { CanDeactivateFn } from '@angular/router';
import { Observable } from 'rxjs';
import { ReportPage } from './pages/report/report.page';

export abstract class ReportLeaveGuard {
    public static readonly canDeactivate: CanDeactivateFn<ReportPage> = (
        page: ReportPage
    ): Observable<boolean> => page.confirmLeave$();
}
