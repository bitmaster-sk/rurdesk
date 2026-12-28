import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { User } from 'src/app/auth/model/user.model';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { UserApi } from 'src/app/user/api/user.api.service';
import { AgentFleetApi } from '../api/agent-fleet.api.service';
import { AgentFleetStatus } from '../constants/agent-fleet-status.enum';
import { AgentRosterConverter, STATE_ORDER } from '../converter/agent-roster.converter';
import { AgentFleetItem } from '../model/agent-fleet.model';

/** Provided by the page, so that every visit starts with fresh data. */
@Injectable()
export class AgentFleetStore {
    private readonly fleetApi = inject(AgentFleetApi);
    private readonly userApi = inject(UserApi);
    private readonly projectContext = inject(ProjectContextStore);
    private readonly destroyRef = inject(DestroyRef);

    private readonly fleet = signal<AgentFleetItem[]>([]);
    private readonly users = signal<User[]>([]);
    private readonly _status = signal(AgentFleetStatus.Loading);

    public readonly status = this._status.asReadonly();

    public readonly rows = computed(() =>
        AgentRosterConverter.toRows(this.fleet(), this.users(), this.projectContext.projects())
    );

    /** Null shows the agents of every state. */
    public readonly filter = signal<AgentState | null>(null);

    public readonly shownRows = computed(() => {
        const filter = this.filter();
        return filter === null ? this.rows() : this.rows().filter(row => row.state === filter);
    });

    /** Every filter with the number of its agents. */
    public readonly filters = computed(() => [
        { state: null, count: this.rows().length },
        ...STATE_ORDER.map(state => ({
            state,
            count: this.rows().filter(row => row.state === state).length
        }))
    ]);

    /** Counts every agent, whatever the filter shows. */
    public readonly summary = computed(() => ({
        agents: this.rows().length,
        running: this.rows().filter(row => row.isBusy).length,
        queued: this.rows().reduce((sum, row) => sum + row.queueCount, 0)
    }));

    public load(): void {
        this._status.set(AgentFleetStatus.Loading);
        forkJoin([this.fleetApi.load$(), this.userApi.load$()])
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: ([fleet, users]) => {
                    this.fleet.set(fleet);
                    this.users.set(users);
                    this._status.set(AgentFleetStatus.Ready);
                },
                error: () => this._status.set(AgentFleetStatus.Failed)
            });
    }
}
