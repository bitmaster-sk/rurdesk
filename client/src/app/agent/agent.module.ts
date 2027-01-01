import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { AvatarModule } from '../shared/avatar/avatar.module';
import { UiModule } from '../ui/ui.module';
import {
    TablerIconComponent,
    provideTablerIcons,
    IconRobot,
    IconChevronRight,
    IconGitPullRequest,
    IconX,
    IconPlayerPlay,
    IconRefresh,
    IconCircle,
    IconLoader2,
    IconCircleCheck,
    IconClock,
    IconAlertCircle,
    IconCircleMinus,
    IconSparkles,
    IconFileText,
    IconSearch,
    IconFileOff,
    IconChevronDown,
    IconLock,
    IconAdjustmentsHorizontal,
    IconBook2,
    IconHelpCircle,
    IconInfoCircle,
    IconAlertTriangle
} from '@tabler/icons-angular';
import { AgentRunCardComponent } from './components/agent-run-card/agent-run-card.component';
import { RunRecoveryBannerComponent } from './components/run-recovery-banner/run-recovery-banner.component';
import { RunWikiStageComponent } from './components/run-wiki-stage/run-wiki-stage.component';
import { AgentRunSummaryComponent } from './components/agent-run-summary/agent-run-summary.component';
import { AgentStageCardComponent } from './components/agent-stage-card/agent-stage-card.component';
import { AgentStagePlanEditorComponent } from './components/agent-stage-plan-editor/agent-stage-plan-editor.component';
import { AgentStagePlanFormComponent } from './components/agent-stage-plan-form/agent-stage-plan-form.component';
import { AgentEffortMeterComponent } from './components/agent-effort-meter/agent-effort-meter.component';
import { AgentEffortHintComponent } from './components/agent-effort-hint/agent-effort-hint.component';
import { AgentEffortPickerComponent } from './components/agent-effort-picker/agent-effort-picker.component';
import { AgentEffortLabelComponent } from './components/agent-effort-label/agent-effort-label.component';
import { AgentFeedbackBarComponent } from './components/agent-feedback-bar/agent-feedback-bar.component';
import { AgentStateComponent } from './components/agent-state/agent-state.component';
import { AgentStagesBarComponent } from './components/agent-stages-bar/agent-stages-bar.component';
import { AgentBudgetComponent } from './components/agent-budget/agent-budget.component';
import { AgentCellComponent } from './components/agent-cell/agent-cell.component';
import { AgentTimeComponent } from './components/agent-time/agent-time.component';
import { AgentWorkComponent } from './components/agent-work/agent-work.component';

@NgModule({
    declarations: [
        AgentRunCardComponent,
        RunRecoveryBannerComponent,
        RunWikiStageComponent,
        AgentRunSummaryComponent,
        AgentStageCardComponent,
        AgentStagePlanEditorComponent,
        AgentStagePlanFormComponent,
        AgentEffortMeterComponent,
        AgentEffortHintComponent,
        AgentEffortPickerComponent,
        AgentEffortLabelComponent,
        AgentFeedbackBarComponent,
        AgentStateComponent,
        AgentStagesBarComponent,
        AgentBudgetComponent,
        AgentCellComponent,
        AgentTimeComponent,
        AgentWorkComponent
    ],
    imports: [
        CommonModule,
        RouterModule,
        FormsModule,
        ReactiveFormsModule,
        TranslateModule,
        UiModule,
        AvatarModule,
        TablerIconComponent
    ],
    providers: [
        provideTablerIcons({
            IconRobot,
            IconChevronRight,
            IconGitPullRequest,
            IconX,
            IconPlayerPlay,
            IconRefresh,
            IconCircle,
            IconLoader2,
            IconCircleCheck,
            IconClock,
            IconAlertCircle,
            IconCircleMinus,
            IconSparkles,
            IconFileText,
            IconSearch,
            IconFileOff,
            IconChevronDown,
            IconLock,
            IconAdjustmentsHorizontal,
            IconBook2,
            IconHelpCircle,
            IconInfoCircle,
            IconAlertTriangle
        })
    ],
    exports: [
        AgentRunCardComponent,
        RunRecoveryBannerComponent,
        AgentStagePlanEditorComponent,
        AgentStagePlanFormComponent,
        AgentEffortMeterComponent,
        AgentEffortHintComponent,
        AgentEffortPickerComponent,
        AgentEffortLabelComponent,
        AgentFeedbackBarComponent,
        AgentStateComponent,
        AgentStagesBarComponent,
        AgentBudgetComponent,
        AgentCellComponent,
        AgentTimeComponent,
        AgentWorkComponent
    ]
})
export class AgentModule {}
