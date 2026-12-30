import { Injector, runInInjectionContext } from '@angular/core';
import { Observable, Subject, of, throwError } from 'rxjs';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeSubject } from 'src/app/shared/notice/constant/notice-subject.enum';
import { Notice } from 'src/app/shared/notice/model/notice.model';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { AgentFleetApi } from '../api/agent-fleet.api.service';
import { AgentFleetStatus } from '../constants/agent-fleet-status.enum';
import { AgentFleetItem, AgentFleetNotice } from '../model/agent-fleet.model';
import { AgentFleetStore } from './agent-fleet.store';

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

const BUSY = { state: 'working', isBusy: true };

function build(load$: () => Observable<AgentFleetItem[]>) {
    const agentFleet$ = new Subject<Notice<AgentFleetNotice>>();
    const opened$ = new Subject<void>();
    const loadFleet = vi.fn(load$);
    const injector = Injector.create({
        providers: [
            { provide: AgentFleetApi, useValue: { load$: loadFleet } },
            { provide: NoticeService, useValue: { agentFleet$, opened$ } }
        ]
    });
    const store = runInInjectionContext(injector, () => new AgentFleetStore());
    const receive = (payload: Partial<AgentFleetNotice>) =>
        agentFleet$.next({
            subject: NoticeSubject.AgentFleet,
            action: NoticeAction.Update,
            payload: { isFull: false, agents: [], idsRemoved: [], ...payload }
        });
    return { store, receive, opened$, loadFleet };
}

function ids(store: AgentFleetStore): number[] {
    return store.fleet().map(item => item.idUserAgent);
}

describe('AgentFleetStore', () => {
    it('is loading until the fleet arrives', () => {
        const response = new Subject<AgentFleetItem[]>();
        const { store } = build(() => response);

        store.load();
        expect(store.status()).toBe(AgentFleetStatus.Loading);

        response.next([agent(5)]);
        expect(store.status()).toBe(AgentFleetStatus.Ready);
        expect(ids(store)).toEqual([5]);
    });

    it('fails and loads again on the next attempt', () => {
        let response$: Observable<AgentFleetItem[]> = throwError(() => new Error('down'));
        const { store } = build(() => response$);

        store.load();
        expect(store.status()).toBe(AgentFleetStatus.Failed);

        const response = new Subject<AgentFleetItem[]>();
        response$ = response;
        store.load();
        expect(store.status()).toBe(AgentFleetStatus.Loading);
        response.next([agent(5)]);
        expect(store.status()).toBe(AgentFleetStatus.Ready);
    });

    it('replaces the fleet with a whole one', () => {
        const { store, receive } = build(() => of([agent(1), agent(2)]));
        store.load();

        receive({ isFull: true, agents: [agent(3)] });

        expect(ids(store)).toEqual([3]);
    });

    it('adds, changes and removes the agents of a change', () => {
        const { store, receive } = build(() => of([agent(1), agent(2), agent(3)]));
        store.load();

        receive({ agents: [agent(2, BUSY), agent(4)], idsRemoved: [1] });

        expect(ids(store).sort()).toEqual([2, 3, 4]);
        expect(store.fleet().find(item => item.idUserAgent === 2)?.isBusy).toBe(true);
    });

    it('loads again on a new connection and keeps what it shows meanwhile', () => {
        const responses = [new Subject<AgentFleetItem[]>(), new Subject<AgentFleetItem[]>()];
        const { store, opened$, loadFleet } = build(
            () => responses[loadFleet.mock.calls.length - 1]
        );
        store.load();
        responses[0].next([agent(1)]);

        opened$.next();
        expect(loadFleet).toHaveBeenCalledTimes(2);
        expect(store.status()).toBe(AgentFleetStatus.Ready);
        expect(ids(store)).toEqual([1]);

        responses[1].next([agent(2)]);
        expect(ids(store)).toEqual([2]);
    });

    it('keeps the fleet when a later load fails', () => {
        let response$: Observable<AgentFleetItem[]> = of([agent(1)]);
        const { store } = build(() => response$);
        store.load();

        response$ = throwError(() => new Error('down'));
        store.load();

        expect(store.status()).toBe(AgentFleetStatus.Ready);
        expect(ids(store)).toEqual([1]);
    });

    it('recovers from a failed first load with a whole fleet', () => {
        const { store, receive } = build(() => throwError(() => new Error('down')));
        store.load();

        receive({ agents: [agent(1)] });
        expect(store.status()).toBe(AgentFleetStatus.Failed);

        receive({ isFull: true, agents: [agent(1)] });
        expect(store.status()).toBe(AgentFleetStatus.Ready);
    });

    it('does not take a change for the whole fleet', () => {
        const { store, receive } = build(() => new Subject());
        store.load();

        receive({ agents: [agent(1)] });

        expect(store.status()).toBe(AgentFleetStatus.Loading);
    });

    it('drops a response that a whole fleet overtook, not one overtaken by a change', () => {
        const responses = [new Subject<AgentFleetItem[]>(), new Subject<AgentFleetItem[]>()];
        const { store, receive, loadFleet } = build(
            () => responses[loadFleet.mock.calls.length - 1]
        );

        store.load();
        receive({ isFull: true, agents: [agent(1)] });
        responses[0].next([agent(9)]);
        expect(ids(store)).toEqual([1]);

        store.load();
        receive({ agents: [agent(2)] });
        responses[1].next([agent(1), agent(2, BUSY)]);
        expect(ids(store)).toEqual([1, 2]);
        expect(store.working()).toBe(1);
    });

    it('drops the response of an earlier load', () => {
        const responses = [new Subject<AgentFleetItem[]>(), new Subject<AgentFleetItem[]>()];
        const { store, loadFleet } = build(() => responses[loadFleet.mock.calls.length - 1]);

        store.load();
        store.load();
        responses[1].next([agent(2)]);
        responses[0].next([agent(1)]);

        expect(ids(store)).toEqual([2]);
    });

    it('forgets the fleet and the pending response on reset', () => {
        const responses = [new Subject<AgentFleetItem[]>(), new Subject<AgentFleetItem[]>()];
        const { store, loadFleet } = build(() => responses[loadFleet.mock.calls.length - 1]);
        store.load();
        responses[0].next([agent(1, BUSY)]);
        store.load();

        store.reset();
        expect(store.status()).toBe(AgentFleetStatus.Loading);
        expect(store.working()).toBe(0);

        responses[1].next([agent(1)]);
        expect(ids(store)).toEqual([]);
    });

    it('counts the offline agents', () => {
        const { store } = build(() =>
            of([agent(1, { state: 'offline', isBusy: true }), agent(2, { state: 'failed' })])
        );
        store.load();

        expect(store.offline()).toBe(1);
        expect(store.failed()).toBe(1);
        expect(store.working()).toBe(1);
    });

    it('counts busy, failed and waiting agents, not their work', () => {
        const { store } = build(() =>
            of([
                agent(1, { state: 'failed', isBusy: true }),
                agent(2, { state: 'waiting', isBusy: true }),
                agent(3, { state: 'waiting' }),
                agent(4, BUSY),
                agent(5, { state: 'queued', queueCount: 3 }),
                agent(6)
            ])
        );
        store.load();

        expect([store.working(), store.failed(), store.waiting()]).toEqual([3, 1, 2]);
    });
});
