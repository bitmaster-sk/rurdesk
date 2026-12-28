import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { AgentWorkView } from 'src/app/agent/entity/agent-work.entity';
import { AgentFleetStatus } from '../../constants/agent-fleet-status.enum';
import { AgentRosterRow } from '../../entity/agent-roster-row.entity';
import { AgentFleetStore } from '../../store/agent-fleet.store';

@Component({
    selector: 'app-agents',
    templateUrl: './agents.page.html',
    styleUrls: ['./agents.page.scss'],
    providers: [AgentFleetStore],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgentsPage implements OnInit {
    protected readonly store = inject(AgentFleetStore);

    protected readonly AgentFleetStatus = AgentFleetStatus;
    protected readonly AgentState = AgentState;

    /** Agents whose waiting tasks are all shown. */
    private readonly idsExpanded = signal<ReadonlySet<number>>(new Set());

    public ngOnInit(): void {
        this.store.load();
    }

    protected isExpanded(row: AgentRosterRow): boolean {
        return this.idsExpanded().has(row.idUserAgent);
    }

    protected shownWaiting(row: AgentRosterRow): AgentWorkView[] {
        return this.isExpanded(row) ? row.waiting : row.waiting.slice(0, 1);
    }

    protected hasWork(row: AgentRosterRow): boolean {
        return row.waiting.length > 0 || row.working !== null;
    }

    protected onToggle(row: AgentRosterRow): void {
        const ids = new Set(this.idsExpanded());
        if (!ids.delete(row.idUserAgent)) {
            ids.add(row.idUserAgent);
        }
        this.idsExpanded.set(ids);
    }
}
