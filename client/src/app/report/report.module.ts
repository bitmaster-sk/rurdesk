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
    IconSparkles,
    IconTrash,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { AgentDialogueModule } from '../agent-dialogue/agent-dialogue.module';
import { CoreModule } from '../core/core.module';
import { SharedModule } from '../shared/shared.module';
import { UiModule } from '../ui/ui.module';
import { ReportActionsComponent } from './components/report-actions/report-actions.component';
import { ReportAgentPanelComponent } from './components/report-agent-panel/report-agent-panel.component';
import { ReportBlockComponent } from './components/report-block/report-block.component';
import { ReportFilterBarComponent } from './components/report-filter-bar/report-filter-bar.component';
import { ReportBlockDialogComponent } from './components/report-block-dialog/report-block-dialog.component';
import { ReportBlockToolbarComponent } from './components/report-block-toolbar/report-block-toolbar.component';
import { ReportConflictDialogComponent } from './components/report-conflict-dialog/report-conflict-dialog.component';
import { ReportCopyDialogComponent } from './components/report-copy-dialog/report-copy-dialog.component';
import { ReportDraftOfferComponent } from './components/report-draft-offer/report-draft-offer.component';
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
        ReportAgentPanelComponent,
        ReportDraftOfferComponent,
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
        // Before the modules that bring routes of their own.
        ReportRoutingModule,
        CoreModule,
        AgentDialogueModule,
        DragDropModule,
        FormsModule,
        ReactiveFormsModule,
        SharedModule,
        UiModule,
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
            IconSparkles,
            IconTrash
        })
    ]
})
export class ReportModule {}
