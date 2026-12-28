import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';
import { User } from 'src/app/auth/model/user.model';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { UserApi } from 'src/app/user/api/user.api.service';
import { AgentFleetApi } from '../api/agent-fleet.api.service';
import { AgentFleetStatus } from '../constants/agent-fleet-status.enum';
import { AgentRosterConverter } from '../converter/agent-roster.converter';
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
