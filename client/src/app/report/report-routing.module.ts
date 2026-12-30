import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { ReportListPage } from './pages/report-list/report-list.page';
import { ReportPage } from './pages/report/report.page';
import { ReportLeaveGuard } from './report-leave.guard';

const routes: Routes = [
    { path: '', component: ReportListPage },
    {
        path: ':idReport',
        component: ReportPage,
        canDeactivate: [ReportLeaveGuard.canDeactivate]
    }
];

@NgModule({
    imports: [RouterModule.forChild(routes)],
    exports: [RouterModule]
})
export class ReportRoutingModule {}
