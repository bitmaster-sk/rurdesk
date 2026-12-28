import { Injector, runInInjectionContext, signal } from '@angular/core';
import { Observable, Subject, of, throwError } from 'rxjs';
import { User } from 'src/app/auth/model/user.model';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { Project } from 'src/app/project/model/project.model';
import { UserApi } from 'src/app/user/api/user.api.service';
import { AgentFleetApi } from '../api/agent-fleet.api.service';
import { AgentFleetStatus } from '../constants/agent-fleet-status.enum';
import { AgentFleetItem } from '../model/agent-fleet.model';
import { AgentFleetStore } from './agent-fleet.store';

const FLEET: AgentFleetItem[] = [
    {
        idUserAgent: 5,
        state: 'working',
        isBusy: true,
        waiting: [],
        working: {
            idProject: 1,
            idIssuePublic: 319,
            issueTitle: 'Agents roster',
            releaseName: null,
            stage: 'design'
        }
    }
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
});
