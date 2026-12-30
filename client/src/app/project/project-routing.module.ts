import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';
import { ProjectSettingsPage } from './pages/project-settings/project-settings.page';
import { ProjectResolver } from './project.resolver';
import { ProjectPage } from './pages/project/project.page';
import { ProjectMemberResolver } from './project-member.resolver';
import { ProjectBuilderComponent } from './pages/project-builder/project-builder.component';
import { ProjectLayoutComponent } from './pages/project-layout/project-layout.component';
import { ProjectOwnerGuard } from './project-owner.guard';
import { PROJECT_SETTINGS_SECTIONS } from './constants/project-settings-sections';

const routes: Routes = [
    {
        path: ':idProject',
        component: ProjectLayoutComponent,
        resolve: {
            project: ProjectResolver,
            users: ProjectMemberResolver
        },
        children: [
            { path: 'view', component: ProjectPage },
            {
                path: 'settings',
                component: ProjectSettingsPage,
                canActivate: [ProjectOwnerGuard.canActivate],
                children: [
                    ...PROJECT_SETTINGS_SECTIONS.map(({ path }) => ({ path, children: [] })),
                    { path: '**', redirectTo: '' }
                ]
            },
            { path: 'project-builder', component: ProjectBuilderComponent },
            {
                path: 'issue',
                loadChildren: () => import('../issue/issue.module').then(m => m.IssueModule)
            },
            {
                path: 'release',
                loadChildren: () => import('../release/release.module').then(m => m.ReleaseModule)
            },
            {
                path: 'report',
                loadChildren: () => import('../report/report.module').then(m => m.ReportModule)
            },
            {
                path: 'wiki',
                loadChildren: () => import('../wiki/wiki.module').then(m => m.WikiModule)
            }
        ]
    }
];

@NgModule({
    imports: [RouterModule.forChild(routes)],
    exports: [RouterModule]
})
export class ProjectRoutingModule {}
