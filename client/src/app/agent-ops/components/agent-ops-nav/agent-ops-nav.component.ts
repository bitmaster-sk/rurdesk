import { ChangeDetectionStrategy, Component } from '@angular/core';
import { IsActiveMatchOptions } from '@angular/router';

/** The pages of the Agents module. */
@Component({
    selector: 'app-agent-ops-nav',
    templateUrl: './agent-ops-nav.component.html',
    styleUrls: ['./agent-ops-nav.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgentOpsNavComponent {
    protected readonly links = [
        { path: '/agents', label: 'AGENT_OPS.NAV.AGENTS' },
        { path: '/agents/runs', label: 'AGENT_OPS.NAV.RUNS' }
    ];

    protected readonly activeOptions: IsActiveMatchOptions = {
        paths: 'exact',
        queryParams: 'ignored',
        matrixParams: 'ignored',
        fragment: 'ignored'
    };
}
