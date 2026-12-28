import { Injector, runInInjectionContext, signal } from '@angular/core';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { User } from 'src/app/auth/model/user.model';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { Project } from 'src/app/project/model/project.model';
import { UserApi } from 'src/app/user/api/user.api.service';
import { AgentFleetApi } from '../api/agent-fleet.api.service';
import { AgentFleetStatus } from '../constants/agent-fleet-status.enum';
import { AgentFleetItem, AgentFleetWork } from '../model/agent-fleet.model';
import { AgentFleetStore } from './agent-fleet.store';

const WORK: AgentFleetWork = {
    idProject: 1,
    idIssuePublic: 319,
    issueTitle: 'Agents roster',
    idRelease: null,
    releaseName: null,
    stage: 'design',
    elapsedMs: 0,
    runningSince: null,
    isStale: false,
    waitReason: null
};

function agent(idUserAgent: number, row: Partial<AgentFleetItem> = {}): AgentFleetItem {
    return {
        idUserAgent,
        state: 'idle',
        isBusy: false,
        queueCount: 0,
        waiting: [],
        failed: [],
        working: null,
        ...row
    };
}

const FLEET = [agent(5, { state: 'working', isBusy: true, working: WORK })];

const MIXED_FLEET = [
    agent(1, { state: 'failed', isBusy: true, failed: [WORK], working: WORK, queueCount: 2 }),
    agent(2, { state: 'waiting', isBusy: true, waiting: [WORK], working: WORK }),
    agent(3, { state: 'working', isBusy: true, working: WORK, queueCount: 1 }),
    agent(4, { state: 'queued', queueCount: 3 }),
    agent(5),
    agent(6)
];

const USERS = [{ idUser: 5, name: 'Coder' }] as User[];

function buildStore(fleet$: () => Observable<AgentFleetItem[]>) {
    const projects = signal<Project[]>([]);
    const injector = Injector.create({
        providers: [
            { provide: AgentFleetApi, useValue: { load$: fleet$ } },
            { provide: UserApi, useValue: { load$: () => of(USERS) } },
            { provide: ProjectContextStore, useValue: { projects } }
        ]
    });
    return { store: runInInjectionContext(injector, () => new AgentFleetStore()), projects };
}

describe('AgentFleetStore', () => {
    it('is loading until the fleet arrives', () => {
        const response = new Subject<AgentFleetItem[]>();
        const { store } = buildStore(() => response);

        store.load();
        expect(store.status()).toBe(AgentFleetStatus.Loading);
        expect(store.rows()).toEqual([]);

        response.next(FLEET);
        response.complete();
        expect(store.status()).toBe(AgentFleetStatus.Ready);
        expect(store.rows().map(row => row.name)).toEqual(['Coder']);
    });

    it('fails and loads again on the next attempt', () => {
        let response$: Observable<AgentFleetItem[]> = throwError(() => new Error('down'));
        const { store } = buildStore(() => response$);

        store.load();
        expect(store.status()).toBe(AgentFleetStatus.Failed);

        response$ = of(FLEET);
        store.load();
        expect(store.status()).toBe(AgentFleetStatus.Ready);
        expect(store.rows()).toHaveLength(1);
    });

    it('adds the name of a project that arrives after the fleet', () => {
        const { store, projects } = buildStore(() => of(FLEET));

        store.load();
        expect(store.rows()[0].working?.project).toBeNull();

        const project: Project = { idProject: 1, name: 'RuRdesk', color: '#123456' };
        projects.set([project]);
        expect(store.rows()[0].working?.project).toBe('RuRdesk');
    });

    it('counts the agents of every state', () => {
        const { store } = buildStore(() => of(MIXED_FLEET));

        store.load();
        expect(store.filters()).toEqual([
            { state: null, count: 6 },
            { state: AgentState.Failed, count: 1 },
            { state: AgentState.Waiting, count: 1 },
            { state: AgentState.Working, count: 1 },
            { state: AgentState.Queued, count: 1 },
            { state: AgentState.Idle, count: 2 }
        ]);
    });

    it('sums up every busy agent and the whole queue', () => {
        const { store } = buildStore(() => of(MIXED_FLEET));

        store.load();
        expect(store.summary()).toEqual({ agents: 6, running: 3, queued: 6 });
    });

    it('filters the rows, not the counts, and keeps the filter for new data', () => {
        const { store } = buildStore(() => of(MIXED_FLEET));
        store.load();
        const filters = store.filters();
        const summary = store.summary();

        store.filter.set(AgentState.Queued);
        expect(store.shownRows().map(row => row.idUserAgent)).toEqual([4]);
        expect(store.filters()).toEqual(filters);
        expect(store.summary()).toEqual(summary);

        store.load();
        expect(store.shownRows().map(row => row.idUserAgent)).toEqual([4]);

        store.filter.set(null);
        expect(store.shownRows()).toHaveLength(6);
    });
});
