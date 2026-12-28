import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { AGENT_STATE_LABELS, AgentState } from 'src/app/agent/constants/agent-state.enum';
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

    /** Agents whose failed and waiting tasks are all shown. */
    private readonly idsExpanded = signal<ReadonlySet<number>>(new Set());

    public ngOnInit(): void {
        this.store.load();
    }

    protected filterLabel(state: AgentState | null): string {
        return state === null ? 'AGENT_OPS.FILTER.ALL' : AGENT_STATE_LABELS[state];
    }

    protected isExpanded(row: AgentRosterRow): boolean {
        return this.idsExpanded().has(row.idUserAgent);
    }

    protected shownExceptions(row: AgentRosterRow): AgentWorkView[] {
        return this.isExpanded(row) ? row.exceptions : row.mainExceptions;
    }

    /** Running work comes first unless something else needs a person. */
    protected isWorkFirst(row: AgentRosterRow): boolean {
        return row.state === AgentState.Working;
    }

    protected hasWork(row: AgentRosterRow): boolean {
        return row.exceptions.length > 0 || row.isBusy;
    }

    protected onToggle(row: AgentRosterRow): void {
        const ids = new Set(this.idsExpanded());
        if (!ids.delete(row.idUserAgent)) {
            ids.add(row.idUserAgent);
        }
        this.idsExpanded.set(ids);
    }
}
