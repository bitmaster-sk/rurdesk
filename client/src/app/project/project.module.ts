import { NgModule } from '@angular/core';
import { ProjectPage } from './pages/project/project.page';
import { ProjectRoutingModule } from './project-routing.module';
import { CoreModule } from '../core/core.module';
import { ProjectFormComponent } from './components/project-form/project-form.component';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { SharedModule } from '../shared/shared.module';
import { ProjectFormWindowComponent } from './components/project-form-window/project-form-window.component';
import { ProjectSettingsPage } from './pages/project-settings/project-settings.page';
import { StateModule } from '../state/state.module';
import { SeverityModule } from '../severity/severity.module';
import { IssueTypeModule } from '../issue-type/issue-type.module';
import { TagModule } from '../tag/tag.module';
import { CustomFieldModule } from '../custom-field/custom-field.module';
import { BaseChartDirective } from 'ng2-charts';
import { PinModule } from '../pin/pin.module';
import { RouterModule } from '@angular/router';
import { UiModule } from '../ui/ui.module';
import { ProjectBuilderComponent } from './pages/project-builder/project-builder.component';
import { ProjectBuilderStepInputComponent } from './components/project-builder-step-input/project-builder-step-input.component';
import { ProjectBuilderStepStagingComponent } from './components/project-builder-step-staging/project-builder-step-staging.component';
import { ProjectBuilderStepSuccessComponent } from './components/project-builder-step-success/project-builder-step-success.component';
import { StagedIssueTreeNodeComponent } from './components/staged-issue-tree-node/staged-issue-tree-node.component';
import { StagedIssueTreeComponent } from './components/staged-issue-tree/staged-issue-tree.component';
import { ProjectSettingsOverviewComponent } from './components/project-settings-overview/project-settings-overview.component';
import { ProjectMembersComponent } from './components/project-members/project-members.component';
import { ProjectLayoutComponent } from './pages/project-layout/project-layout.component';
import { ProjectStatsChartComponent } from './components/project-stats-chart/project-stats-chart.component';
import { StatsBarChartComponent } from './components/stats-bar-chart/stats-bar-chart.component';
import { WorkloadBarListComponent } from './components/workload-bar-list/workload-bar-list.component';
import { GitIntegrationListComponent } from './components/git-integration-list/git-integration-list.component';
import { GitIntegrationSettingsComponent } from './components/git-integration-settings/git-integration-settings.component';
import {
    TablerIconComponent,
    provideTablerIcons,
    IconSettings,
    IconFlag,
    IconAlertTriangle,
    IconDeviceFloppy,
    IconCancel,
    IconUsers,
    IconLock,
    IconTrash,
    IconPlus,
    IconGitBranch,
    IconPencil,
    IconSettingsAutomation,
    IconBolt,
    IconPin,
    IconChartBar,
    IconSparkles,
    IconArrowLeft,
    IconChevronLeft,
    IconChevronRight,
    IconRefresh,
    IconCheck,
    IconX,
    IconList,
    IconCircleCheck,
    IconHistory,
    IconInfoCircle,
    IconCategory,
    IconTag,
    IconListDetails,
    IconPlugConnected,
    IconFilter
} from '@tabler/icons-angular';
import { WorkflowEventStateMapComponent } from './components/workflow-event-state-map/workflow-event-state-map.component';
import { AgentSkillMatrixComponent } from './components/agent-skill-matrix/agent-skill-matrix.component';
import { AgentModule } from '../agent/agent.module';
import { CommandRegistryService } from '../core/command/command-registry.service';
import { NavigationCommandProvider } from './command/navigation.command-provider';
import { SavedViewCommandProvider } from './command/saved-view.command-provider';
import { PeopleCommandProvider } from './command/people.command-provider';
import { WikiCommandProvider } from '../wiki/command/wiki.command-provider';
import { ReleaseCommandProvider } from '../release/command/release.command-provider';
import { ReportCommandProvider } from '../report/command/report.command-provider';

@NgModule({
    declarations: [
        ProjectPage,
        ProjectFormComponent,
        ProjectFormWindowComponent,
        ProjectSettingsPage,
        ProjectSettingsOverviewComponent,
        ProjectBuilderComponent,
        ProjectBuilderStepInputComponent,
        ProjectBuilderStepStagingComponent,
        ProjectBuilderStepSuccessComponent,
        StagedIssueTreeNodeComponent,
        StagedIssueTreeComponent,
        ProjectMembersComponent,
        ProjectLayoutComponent,
        ProjectStatsChartComponent,
        StatsBarChartComponent,
        WorkloadBarListComponent,
        GitIntegrationListComponent,
        GitIntegrationSettingsComponent,
        WorkflowEventStateMapComponent,
        AgentSkillMatrixComponent
    ],
    imports: [
        CoreModule,
        RouterModule,
        ProjectRoutingModule,
        SharedModule,
        FormsModule,
        ReactiveFormsModule,
        StateModule,
        SeverityModule,
        IssueTypeModule,
        TagModule,
        CustomFieldModule,
        BaseChartDirective,
        PinModule,
        UiModule,
        TablerIconComponent,
        AgentModule
    ],
    providers: [
        provideTablerIcons({
            IconSettings,
            IconFlag,
            IconAlertTriangle,
            IconDeviceFloppy,
            IconCancel,
            IconUsers,
            IconLock,
            IconTrash,
            IconPlus,
            IconGitBranch,
            IconPencil,
            IconSettingsAutomation,
            IconBolt,
            IconPin,
            IconChartBar,
            IconSparkles,
            IconArrowLeft,
            IconChevronLeft,
            IconChevronRight,
            IconRefresh,
            IconCheck,
            IconX,
            IconList,
            IconCircleCheck,
            IconHistory,
            IconInfoCircle,
            IconCategory,
            IconTag,
            IconListDetails,
            IconPlugConnected,
            IconFilter
        })
    ]
})
export class ProjectModule {
    // Lazy modules can't be collected via an injector token — register imperatively on load.
    public constructor(
        registry: CommandRegistryService,
        nav: NavigationCommandProvider,
        people: PeopleCommandProvider,
        savedViews: SavedViewCommandProvider,
        wiki: WikiCommandProvider,
        releases: ReleaseCommandProvider,
        reports: ReportCommandProvider
    ) {
        registry.register(nav);
        registry.register(people);
        registry.register(savedViews);
        registry.register(wiki);
        registry.register(releases);
        registry.register(reports);
    }
}
