import { DragDropModule } from '@angular/cdk/drag-drop';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import {
    IconArrowDown,
    IconArrowLeft,
    IconArrowUp,
    IconCopy,
    IconDeviceFloppy,
    IconDotsVertical,
    IconFilter,
    IconGripVertical,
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
import { ReportBlockDialogComponent } from './components/report-block-dialog/report-block-dialog.component';
import { ReportBlockToolbarComponent } from './components/report-block-toolbar/report-block-toolbar.component';
import { ReportConflictDialogComponent } from './components/report-conflict-dialog/report-conflict-dialog.component';
import { ReportCopyDialogComponent } from './components/report-copy-dialog/report-copy-dialog.component';
import { ReportFiltersDialogComponent } from './components/report-filters-dialog/report-filters-dialog.component';
import { ReportValueInputComponent } from './components/report-value-input/report-value-input.component';
import { ReportListPage } from './pages/report-list/report-list.page';
import { ReportPage } from './pages/report/report.page';
import { ReportRoutingModule } from './report-routing.module';

@NgModule({
    declarations: [
        ReportListPage,
        ReportPage,
        ReportActionsComponent,
        ReportBlockComponent,
        ReportFilterBarComponent,
        ReportBlockDialogComponent,
        ReportBlockToolbarComponent,
        ReportConflictDialogComponent,
        ReportCopyDialogComponent,
        ReportFiltersDialogComponent,
        ReportValueInputComponent
    ],
    imports: [
        CoreModule,
        DragDropModule,
        FormsModule,
        ReactiveFormsModule,
        SharedModule,
        UiModule,
        ReportRoutingModule,
        TablerIconComponent
    ],
    providers: [
        provideTablerIcons({
            IconArrowDown,
            IconArrowLeft,
            IconArrowUp,
            IconCopy,
            IconDeviceFloppy,
            IconDotsVertical,
            IconFilter,
            IconGripVertical,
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
