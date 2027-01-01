import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AgentsPage } from './pages/agents/agents.page';
import { RunsPage } from './pages/runs/runs.page';

const routes: Routes = [
    { path: '', component: AgentsPage },
    { path: 'runs', component: RunsPage }
];

@NgModule({
    imports: [RouterModule.forChild(routes)],
    exports: [RouterModule]
})
export class AgentOpsRoutingModule {}
