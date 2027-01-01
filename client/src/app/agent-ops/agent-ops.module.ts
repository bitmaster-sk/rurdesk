import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import {
    IconActivity,
    IconAlertTriangle,
    IconBan,
    IconCheck,
    IconCircleCheck,
    IconClock,
    IconGitMerge,
    IconGitPullRequest,
    IconGitPullRequestClosed,
    IconHourglass,
    IconMessage,
    IconMessageQuestion,
    IconPlayerPlay,
    IconPlugConnectedX,
    IconPoint,
    IconRefresh,
    IconRobot,
    IconThumbUp,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { AgentModule } from '../agent/agent.module';
import { AvatarModule } from '../shared/avatar/avatar.module';
import { UiModule } from '../ui/ui.module';
import { AgentOpsRoutingModule } from './agent-ops-routing.module';
import { AgentActivityComponent } from './components/agent-activity/agent-activity.component';
import { AgentOpsNavComponent } from './components/agent-ops-nav/agent-ops-nav.component';
import { RunFiltersComponent } from './components/run-filters/run-filters.component';
import { AgentsPage } from './pages/agents/agents.page';
import { RunsPage } from './pages/runs/runs.page';

@NgModule({
    declarations: [
        AgentsPage,
        RunsPage,
        AgentActivityComponent,
        AgentOpsNavComponent,
        RunFiltersComponent
    ],
    imports: [
        CommonModule,
        FormsModule,
        TranslateModule,
        TablerIconComponent,
        UiModule,
        AgentModule,
        AvatarModule,
        AgentOpsRoutingModule
    ],
    providers: [
        provideTablerIcons({
            IconActivity,
            IconAlertTriangle,
            IconBan,
            IconCheck,
            IconCircleCheck,
            IconClock,
            IconGitMerge,
            IconGitPullRequest,
            IconGitPullRequestClosed,
            IconHourglass,
            IconMessage,
            IconMessageQuestion,
            IconPlayerPlay,
            IconPlugConnectedX,
            IconPoint,
            IconRefresh,
            IconRobot,
            IconThumbUp
        })
    ]
})
export class AgentOpsModule {}
