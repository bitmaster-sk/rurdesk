import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import {
    IconArrowLeft,
    IconDeviceFloppy,
    IconDotsVertical,
    IconPencil,
    IconPlus,
    IconPrinter,
    IconReportAnalytics,
    IconReportOff,
    IconShare,
    IconTrash,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { CoreModule } from '../core/core.module';
import { SharedModule } from '../shared/shared.module';
import { UiModule } from '../ui/ui.module';
import { ReportActionsComponent } from './components/report-actions/report-actions.component';
import { ReportBlockComponent } from './components/report-block/report-block.component';
import { ReportFilterBarComponent } from './components/report-filter-bar/report-filter-bar.component';
import { ReportListPage } from './pages/report-list/report-list.page';
import { ReportPage } from './pages/report/report.page';
import { ReportRoutingModule } from './report-routing.module';

@NgModule({
    declarations: [
        ReportListPage,
        ReportPage,
        ReportActionsComponent,
        ReportBlockComponent,
        ReportFilterBarComponent
    ],
    imports: [
        CoreModule,
        FormsModule,
        ReactiveFormsModule,
        SharedModule,
        UiModule,
        ReportRoutingModule,
        TablerIconComponent
    ],
    providers: [
        provideTablerIcons({
            IconArrowLeft,
            IconDeviceFloppy,
            IconDotsVertical,
            IconPencil,
            IconPlus,
            IconPrinter,
            IconReportAnalytics,
            IconReportOff,
            IconShare,
            IconTrash
        })
    ]
})
export class ReportModule {}
