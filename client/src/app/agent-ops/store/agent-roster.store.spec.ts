import { Injector, runInInjectionContext, signal } from '@angular/core';
import { Observable, Subject, of, throwError } from 'rxjs';
import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { User } from 'src/app/auth/model/user.model';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { Project } from 'src/app/project/model/project.model';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeSubject } from 'src/app/shared/notice/constant/notice-subject.enum';
import { Notice } from 'src/app/shared/notice/model/notice.model';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { UserApi } from 'src/app/user/api/user.api.service';
import { AgentFleetApi } from '../api/agent-fleet.api.service';
import { AgentFleetStatus } from '../constants/agent-fleet-status.enum';
import { AgentFleetItem, AgentFleetNotice, AgentFleetWork } from '../model/agent-fleet.model';
import { AgentFleetStore } from './agent-fleet.store';
import { AgentRosterStore } from './agent-roster.store';

const WORK: AgentFleetWork = {
    idProject: 1,
    idIssuePublic: 319,
    issueTitle: 'Agents roster',
    idRelease: null,
    releaseName: null,
    idConversation: null,
    conversationTitle: null,
    idReport: null,
    reportName: null,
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
        offlineSince: null,
        isBusy: false,
        queueCount: 0,
        waiting: [],
        failed: [],
        working: null,
        isHiddenWaiting: false,
        isHiddenFailed: false,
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

function buildStore(
    fleet$: () => Observable<AgentFleetItem[]>,
    users$: () => Observable<User[]> = () => of(USERS)
) {
    const projects = signal<Project[]>([]);
    const agentFleet$ = new Subject<Notice<AgentFleetNotice>>();
    const loadFleet = vi.fn(fleet$);
    const loadUsers = vi.fn(users$);
    const injector = Injector.create({
        providers: [
            { provide: AgentFleetApi, useValue: { load$: loadFleet } },
            { provide: NoticeService, useValue: { agentFleet$, opened$: new Subject<void>() } },
            { provide: UserApi, useValue: { load$: loadUsers } },
            { provide: ProjectContextStore, useValue: { projects } },
            { provide: AgentFleetStore, useClass: AgentFleetStore, deps: [] }
        ]
    });
    const store = runInInjectionContext(injector, () => new AgentRosterStore());
    const receive = (payload: Partial<AgentFleetNotice>) =>
        agentFleet$.next({
            subject: NoticeSubject.AgentFleet,
            action: NoticeAction.Update,
            payload: { isFull: false, agents: [], idsRemoved: [], ...payload }
        });
    return { store, projects, receive, loadFleet, loadUsers };
}

describe('AgentRosterStore', () => {
    it('is loading until both the fleet and the users arrive', () => {
        const users = new Subject<User[]>();
        const { store } = buildStore(
            () => of(FLEET),
            () => users
        );

        store.load();
        expect(store.status()).toBe(AgentFleetStatus.Loading);

        users.next(USERS);
        expect(store.status()).toBe(AgentFleetStatus.Ready);
        expect(store.rows().map(row => row.name)).toEqual(['Coder']);
    });

    it.each(['fleet', 'users'])('fails without the %s and loads both again', missing => {
        let isDown = true;
        const answer = <T>(name: string, data: T): Observable<T> =>
            isDown && name === missing ? throwError(() => new Error('down')) : of(data);
        const { store, loadFleet, loadUsers } = buildStore(
            () => answer('fleet', FLEET),
            () => answer('users', USERS)
        );

        store.load();
        expect(store.status()).toBe(AgentFleetStatus.Failed);

        isDown = false;
        store.load();
        expect(store.status()).toBe(AgentFleetStatus.Ready);
        expect(loadFleet).toHaveBeenCalledTimes(2);
        expect(loadUsers).toHaveBeenCalledTimes(2);
    });

    it('keeps showing the agents when a later load of the users fails', () => {
        let users$: Observable<User[]> = of(USERS);
        const { store } = buildStore(
            () => of(FLEET),
            () => users$
        );
        store.load();

        users$ = throwError(() => new Error('down'));
        store.load();

        expect(store.status()).toBe(AgentFleetStatus.Ready);
        expect(store.rows()[0].name).toBe('Coder');
    });

    it('asks once for the name of an agent it does not know', () => {
        let users = USERS;
        const { store, receive, loadUsers } = buildStore(
            () => of(FLEET),
            () => of(users)
        );
        store.load();
        expect(loadUsers).toHaveBeenCalledTimes(1);

        const builder: Partial<User> = { idUser: 6, name: 'Builder' };
        users = [...USERS, builder as User];
        receive({ agents: [agent(6)] });
        expect(loadUsers).toHaveBeenCalledTimes(2);
        expect(store.rows().map(row => row.name)).toEqual(['Coder', 'Builder']);

        receive({ agents: [agent(7)] });
        receive({ agents: [agent(7, { state: 'queued', queueCount: 1 })] });
        expect(loadUsers).toHaveBeenCalledTimes(3);
    });

    it('loads the users once for a person it does not know', () => {
        let users = USERS;
        const { store, loadUsers } = buildStore(
            () => of(FLEET),
            () => of(users)
        );
        store.load();

        store.loadNames([5]);
        expect(loadUsers).toHaveBeenCalledTimes(1);

        const anna: Partial<User> = { idUser: 9, name: 'Anna' };
        users = [...USERS, anna as User];
        store.loadNames([5, 9]);
        expect(loadUsers).toHaveBeenCalledTimes(2);
        expect(store.knownUsers().map(user => user.name)).toEqual(['Coder', 'Anna']);

        store.loadNames([404]);
        store.loadNames([404, 9]);
        expect(loadUsers).toHaveBeenCalledTimes(3);
    });

    it('asks again for a person who is missing among the users that were loading', () => {
        const responses: Subject<User[]>[] = [];
        const { store, loadUsers } = buildStore(
            () => of(FLEET),
            () => {
                const response = new Subject<User[]>();
                responses.push(response);
                return response;
            }
        );
        store.load();

        store.loadNames([9]);
        expect(loadUsers).toHaveBeenCalledTimes(1);

        responses[0].next(USERS);
        expect(loadUsers).toHaveBeenCalledTimes(2);
        responses[1].next(USERS);
        expect(loadUsers).toHaveBeenCalledTimes(2);
    });

    it('keeps the filter when an agent changes', () => {
        const { store, receive } = buildStore(() => of(MIXED_FLEET));
        store.load();
        store.filter.set(AgentState.Queued);

        receive({ agents: [agent(5, { state: 'queued', queueCount: 1 })] });

        expect(
            store
                .shownRows()
                .map(row => row.idUserAgent)
                .sort()
        ).toEqual([4, 5]);
        expect(store.summary()).toEqual({ agents: 6, running: 3, queued: 7 });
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

    it.each([AgentState.WaitingOthers, AgentState.Offline])(
        'offers the state %s only while an agent has it or it is filtered',
        optional => {
            let state: string = optional;
            const { store } = buildStore(() => of([{ ...MIXED_FLEET[0], state }]));
            const isOffered = () => store.filters().some(option => option.state === optional);

            store.load();
            expect(isOffered()).toBe(true);
            store.filter.set(optional);
            expect(store.shownRows()).toHaveLength(1);

            state = 'idle';
            store.load();
            expect(isOffered()).toBe(true);
            store.filter.set(null);
            expect(isOffered()).toBe(false);
        }
    );

    it('offers the offline agents right after all', () => {
        const { store } = buildStore(() => of([...MIXED_FLEET, agent(7, { state: 'offline' })]));

        store.load();
        expect(store.filters().slice(0, 3)).toEqual([
            { state: null, count: 7 },
            { state: AgentState.Offline, count: 1 },
            { state: AgentState.Failed, count: 1 }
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
