import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { AgentFleetStatus } from '../constants/agent-fleet-status.enum';
import { AgentRosterConverter, STATE_ORDER } from '../converter/agent-roster.converter';
import { AgentFleetStore } from './agent-fleet.store';
import { AgentUserStore } from './agent-user.store';

/** The states that the filter offers only while an agent has them. */
const OPTIONAL_STATES = [AgentState.Offline, AgentState.WaitingOthers];

@Injectable()
export class AgentRosterStore {
    private readonly fleetStore = inject(AgentFleetStore);
    private readonly projectContext = inject(ProjectContextStore);
    private readonly users = new AgentUserStore();

    public readonly knownUsers = this.users.known;

    public readonly status = computed(() => {
        const status = this.fleetStore.status();
        if (status !== AgentFleetStatus.Ready || this.users.isLoaded()) {
            return status;
        }
        return this.users.isFailed() ? AgentFleetStatus.Failed : AgentFleetStatus.Loading;
    });

    public readonly rows = computed(() =>
        AgentRosterConverter.toRows(
            this.fleetStore.fleet(),
            this.knownUsers(),
            this.projectContext.projects()
        )
    );

    public readonly filter = signal<AgentState | null>(null);

    public readonly shownRows = computed(() => {
        const filter = this.filter();
        return filter === null ? this.rows() : this.rows().filter(row => row.state === filter);
    });

    public readonly filters = computed(() => [
        { state: null, count: this.rows().length },
        ...STATE_ORDER.map(state => ({
            state,
            count: this.rows().filter(row => row.state === state).length
        })).filter(
            ({ state, count }) =>
                !OPTIONAL_STATES.includes(state) || count > 0 || this.filter() === state
        )
    ]);

    public readonly summary = computed(() => ({
        agents: this.rows().length,
        running: this.fleetStore.working(),
        queued: this.rows().reduce((sum, row) => sum + row.queueCount, 0)
    }));

    public constructor() {
        this.fleetStore.changed$
            .pipe(takeUntilDestroyed())
            .subscribe(() =>
                this.loadNames(this.fleetStore.fleet().map(agent => agent.idUserAgent))
            );
    }

    public load(): void {
        this.fleetStore.load();
        this.users.load();
    }

    /** Loads the users again when a name is missing, at most once for each of them. */
    public loadNames(ids: number[]): void {
        this.users.loadNames(ids);
    }
}
