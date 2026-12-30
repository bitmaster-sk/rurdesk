import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { User } from 'src/app/auth/model/user.model';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { UserApi } from 'src/app/user/api/user.api.service';
import { AgentFleetStatus } from '../constants/agent-fleet-status.enum';
import { AgentRosterConverter, STATE_ORDER } from '../converter/agent-roster.converter';
import { AgentFleetStore } from './agent-fleet.store';

/** The states that the filter offers only while an agent has them. */
const OPTIONAL_STATES = [AgentState.Offline, AgentState.WaitingOthers];

@Injectable()
export class AgentRosterStore {
    private readonly fleetStore = inject(AgentFleetStore);
    private readonly userApi = inject(UserApi);
    private readonly projectContext = inject(ProjectContextStore);
    private readonly destroyRef = inject(DestroyRef);

    private readonly users = signal<User[] | null>(null);
    private readonly isUsersFailed = signal(false);
    private usersRequest: Subscription | null = null;
    /** Users outside the fleet whose names are shown. */
    private readonly idsNamed = new Set<number>();
    /** Unknown users that were already loaded for. */
    private readonly idsRequested = new Set<number>();

    public readonly knownUsers = computed(() => this.users() ?? []);

    public readonly status = computed(() => {
        const status = this.fleetStore.status();
        if (status !== AgentFleetStatus.Ready || this.users() !== null) {
            return status;
        }
        return this.isUsersFailed() ? AgentFleetStatus.Failed : AgentFleetStatus.Loading;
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
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.loadUnknownUsers());
    }

    public load(): void {
        this.fleetStore.load();
        this.loadUsers();
    }

    /** Loads the users again when a name is missing, at most once for each of them. */
    public loadNames(ids: number[]): void {
        ids.forEach(id => this.idsNamed.add(id));
        this.loadUnknownUsers();
    }

    private loadUsers(): void {
        this.usersRequest?.unsubscribe();
        this.isUsersFailed.set(false);
        this.usersRequest = this.userApi
            .load$()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: users => {
                    this.users.set(users);
                    this.loadUnknownUsers();
                },
                error: () => this.isUsersFailed.set(true)
            });
    }

    private loadUnknownUsers(): void {
        const users = this.users();
        if (users === null) {
            return;
        }
        const idsKnown = new Set([...users.map(user => user.idUser), ...this.idsRequested]);
        const idsUnknown = [
            ...this.fleetStore.fleet().map(agent => agent.idUserAgent),
            ...this.idsNamed
        ].filter(id => !idsKnown.has(id));
        if (idsUnknown.length > 0) {
            idsUnknown.forEach(id => this.idsRequested.add(id));
            this.loadUsers();
        }
    }
}
