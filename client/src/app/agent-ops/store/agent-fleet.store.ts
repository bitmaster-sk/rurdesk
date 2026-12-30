import { Injectable, computed, inject, signal } from '@angular/core';
import { Subject, Subscription } from 'rxjs';
import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { AgentFleetApi } from '../api/agent-fleet.api.service';
import { AgentFleetStatus } from '../constants/agent-fleet-status.enum';
import { AgentFleetItem, AgentFleetNotice } from '../model/agent-fleet.model';

@Injectable({ providedIn: 'root' })
export class AgentFleetStore {
    private readonly api = inject(AgentFleetApi);
    private readonly sNotice = inject(NoticeService);

    private readonly _fleet = signal<AgentFleetItem[]>([]);
    private readonly _status = signal(AgentFleetStatus.Loading);
    private request: Subscription | null = null;

    public readonly fleet = this._fleet.asReadonly();
    public readonly status = this._status.asReadonly();

    private readonly changedSubject = new Subject<void>();
    public readonly changed$ = this.changedSubject.asObservable();

    public readonly working = computed(() => this._fleet().filter(agent => agent.isBusy).length);
    public readonly offline = computed(() => this.countState(AgentState.Offline));
    public readonly failed = computed(() => this.countState(AgentState.Failed));
    public readonly waiting = computed(() => this.countState(AgentState.Waiting));

    public constructor() {
        this.sNotice.agentFleet$.subscribe(notice => this.receive(notice.payload));
        this.sNotice.opened$.subscribe(() => this.load());
    }

    /** A fleet that is already known stays until the new one arrives, and also when the load fails. */
    public load(): void {
        this.request?.unsubscribe();
        if (this._status() === AgentFleetStatus.Failed) {
            this._status.set(AgentFleetStatus.Loading);
        }
        this.request = this.api.load$().subscribe({
            next: fleet => this.replace(fleet),
            error: () => {
                if (this._status() === AgentFleetStatus.Loading) {
                    this._status.set(AgentFleetStatus.Failed);
                }
            }
        });
    }

    public reset(): void {
        this.request?.unsubscribe();
        this._fleet.set([]);
        this._status.set(AgentFleetStatus.Loading);
    }

    private receive(notice: AgentFleetNotice): void {
        if (notice.isFull) {
            // The pending response may be older than the notice.
            this.request?.unsubscribe();
            this.replace(notice.agents);
            return;
        }
        const ids = new Set([
            ...notice.idsRemoved,
            ...notice.agents.map(agent => agent.idUserAgent)
        ]);
        this._fleet.update(fleet => [
            ...fleet.filter(agent => !ids.has(agent.idUserAgent)),
            ...notice.agents
        ]);
        this.changedSubject.next();
    }

    private replace(fleet: AgentFleetItem[]): void {
        this._fleet.set(fleet);
        this._status.set(AgentFleetStatus.Ready);
        this.changedSubject.next();
    }

    private countState(state: string): number {
        return this._fleet().filter(agent => agent.state === state).length;
    }
}
