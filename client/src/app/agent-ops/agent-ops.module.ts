import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import {
    IconPlugConnectedX,
    IconRobot,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { AgentModule } from '../agent/agent.module';
import { UiModule } from '../ui/ui.module';
import { AgentOpsRoutingModule } from './agent-ops-routing.module';
import { AgentsPage } from './pages/agents/agents.page';

@NgModule({
    declarations: [AgentsPage],
    imports: [
        CommonModule,
        FormsModule,
        TranslateModule,
        TablerIconComponent,
        UiModule,
        AgentModule,
        AgentOpsRoutingModule
    ],
    providers: [provideTablerIcons({ IconPlugConnectedX, IconRobot })]
})
export class AgentOpsModule {}
