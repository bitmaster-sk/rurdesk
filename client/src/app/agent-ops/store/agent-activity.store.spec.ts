import { Injector, runInInjectionContext } from '@angular/core';
import { Subject } from 'rxjs';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeSubject } from 'src/app/shared/notice/constant/notice-subject.enum';
import { Notice } from 'src/app/shared/notice/model/notice.model';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { AgentActivityApi } from '../api/agent-activity.api.service';
import { AgentActivityStatus } from '../constants/agent-activity-status.enum';
import { AgentActivityItem, AgentActivityPage } from '../model/agent-activity.model';
import { AgentActivityStore } from './agent-activity.store';

function event(idEvent: number, values: Partial<AgentActivityItem> = {}): AgentActivityItem {
    return {
        idEvent,
        createdAt: '2026-12-30T10:15:00Z',
        type: 'started',
        stage: 'design',
        idUserAgent: 5,
        idUser: null,
        idProject: 1,
        idIssuePublic: 314,
        issueTitle: 'Activity',
        idRelease: null,
        releaseName: null,
        ...values
    };
}

interface Call {
    idUserAgent: number | null;
    cursor: string | null;
    response: Subject<AgentActivityPage>;
}

function build() {
    const calls: Call[] = [];
    const agentActivity$ = new Subject<Notice<AgentActivityItem>>();
    const opened$ = new Subject<void>();
    const loadPage$ = (idUserAgent: number | null, cursor: string | null) => {
        const response = new Subject<AgentActivityPage>();
        calls.push({ idUserAgent, cursor, response });
        return response;
    };
    const injector = Injector.create({
        providers: [
            { provide: AgentActivityApi, useValue: { loadPage$ } },
            { provide: NoticeService, useValue: { agentActivity$, opened$ } }
        ]
    });
    const store = runInInjectionContext(injector, () => new AgentActivityStore());
    return {
        store,
        calls,
        ids: () => store.items().map(item => item.idEvent),
        receive: (payload: AgentActivityItem) =>
            agentActivity$.next({
                subject: NoticeSubject.AgentActivity,
                action: NoticeAction.Create,
                payload
            }),
        reconnect: () => opened$.next(),
        answer: (ids: (number | AgentActivityItem)[], nextCursor: string | null = null) => {
            const { response } = calls[calls.length - 1];
            response.next({
                items: ids.map(item => (typeof item === 'number' ? event(item) : item)),
                nextCursor
            });
            response.complete();
        },
        fail: () => calls[calls.length - 1].response.error(new Error('down'))
    };
}

describe('AgentActivityStore', () => {
    it('loads the first page and adds the next ones', () => {
        const { store, calls, ids, answer } = build();

        store.load();
        expect(store.status()).toBe(AgentActivityStatus.Loading);
        answer([9, 8], 'c8');
        expect(store.status()).toBe(AgentActivityStatus.Ready);
        expect(store.hasMore()).toBe(true);

        store.loadMore();
        expect(store.isLoadingMore()).toBe(true);
        expect(calls[1]).toMatchObject({ idUserAgent: null, cursor: 'c8' });
        store.loadMore();
        expect(calls).toHaveLength(2);

        answer([7]);
        expect(ids()).toEqual([9, 8, 7]);
        expect(store.hasMore()).toBe(false);
        expect(store.isLoadingMore()).toBe(false);
        store.loadMore();
        expect(calls).toHaveLength(2);
    });

    it('drops what it was loading when the filter changes', () => {
        const { store, calls, ids, answer } = build();
        store.load();
        answer([9, 8], 'c8');
        store.loadMore();

        store.filterBy(5);
        expect(calls[1].response.observed).toBe(false);
        expect(calls[2]).toMatchObject({ idUserAgent: 5, cursor: null });
        expect(store.filter()).toBe(5);
        expect(store.isLoadingMore()).toBe(false);
        expect(ids()).toEqual([]);
        expect(store.status()).toBe(AgentActivityStatus.Loading);

        store.filterBy(null);
        expect(calls[2].response.observed).toBe(false);
        answer([9]);
        expect(ids()).toEqual([9]);
    });

    it('sorts a new event by its number and keeps the version of the list', () => {
        const { store, ids, answer, receive } = build();
        store.load();
        answer([9, event(7, { type: 'done' })]);

        receive(event(8));
        receive(event(10));
        receive(event(7, { type: 'queued' }));

        expect(ids()).toEqual([10, 9, 8, 7]);
        expect(store.items()[3].type).toBe('done');
    });

    it('replaces the received version when a page brings the same event', () => {
        const { store, ids, answer, receive } = build();
        store.load();
        answer([9], 'c9');
        receive(event(8, { idUserAgent: 5 }));

        store.loadMore();
        answer([event(8, { idUserAgent: 6 }), 7]);

        expect(ids()).toEqual([9, 8, 7]);
        expect(store.items()[1].idUserAgent).toBe(6);
    });

    it('leaves out events of other agents while it is filtered', () => {
        const { store, ids, answer, receive } = build();
        store.filterBy(5);
        answer([9]);

        receive(event(10, { idUserAgent: 6 }));
        receive(event(11));

        expect(ids()).toEqual([11, 9]);
    });

    it('keeps an event received while the first page loads', () => {
        const { store, ids, answer, receive } = build();
        store.load();

        receive(event(10));
        receive(event(9, { type: 'queued' }));
        answer([event(9, { type: 'done' }), 8]);

        expect(ids()).toEqual([10, 9, 8]);
        expect(store.items()[1].type).toBe('done');
    });

    it('offers another attempt when the first page fails', () => {
        const { store, ids, answer, fail } = build();
        store.load();
        fail();
        expect(store.status()).toBe(AgentActivityStatus.Failed);

        store.load();
        expect(store.status()).toBe(AgentActivityStatus.Loading);
        answer([9]);
        expect(ids()).toEqual([9]);
    });

    it('keeps the rows when the next page fails', () => {
        const { store, calls, ids, answer, fail } = build();
        store.load();
        answer([9], 'c9');
        store.loadMore();
        fail();

        expect(store.status()).toBe(AgentActivityStatus.Ready);
        expect(store.isMoreFailed()).toBe(true);
        expect(store.isLoadingMore()).toBe(false);
        expect(ids()).toEqual([9]);

        store.loadMore();
        expect(store.isMoreFailed()).toBe(false);
        expect(calls[2].cursor).toBe('c9');
        answer([8]);
        expect(ids()).toEqual([9, 8]);
    });

    describe('after a new connection', () => {
        it('joins the first page and keeps the older rows and the cursor', () => {
            const { store, calls, ids, answer, reconnect } = build();
            store.load();
            answer([9, 8], 'c8');
            store.loadMore();
            answer([7, 6], 'c6');

            reconnect();
            expect(store.status()).toBe(AgentActivityStatus.Ready);
            expect(ids()).toEqual([9, 8, 7, 6]);
            answer([10, 9, 8], 'c8');
            expect(ids()).toEqual([10, 9, 8, 7, 6]);

            store.loadMore();
            expect(calls[3].cursor).toBe('c6');
        });

        it('drops rows that the new page no longer has', () => {
            const { store, ids, answer, reconnect } = build();
            store.load();
            answer([9, 8, 7], 'c7');

            reconnect();
            answer([10, 9, 7], 'c7');

            expect(ids()).toEqual([10, 9, 7]);
        });

        it('replaces the list when events are missing in between', () => {
            const { store, calls, ids, answer, receive, reconnect } = build();
            store.load();
            answer([9, 8], 'c8');

            reconnect();
            receive(event(21));
            answer([20, 19], 'c19');

            expect(ids()).toEqual([21, 20, 19]);
            store.loadMore();
            expect(calls[2].cursor).toBe('c19');
        });

        it('replaces the list with a page that is the last one', () => {
            const { store, ids, answer, reconnect } = build();
            store.load();
            answer([9, 8], 'c8');

            reconnect();
            answer([20]);

            expect(ids()).toEqual([20]);
            expect(store.hasMore()).toBe(false);
        });

        it('drops the next page of a list that was replaced', () => {
            const { store, calls, ids, answer, reconnect } = build();
            store.load();
            answer([9, 8], 'c8');
            store.loadMore();

            reconnect();
            answer([20, 19], 'c19');

            expect(calls[1].response.observed).toBe(false);
            expect(store.isLoadingMore()).toBe(false);
            expect(ids()).toEqual([20, 19]);
        });

        it('still finds the gap when the connection opens again before the answer', () => {
            const { store, calls, ids, answer, receive, reconnect } = build();
            store.load();
            answer([9, 8], 'c8');

            reconnect();
            receive(event(21));
            reconnect();
            expect(calls[1].response.observed).toBe(false);
            answer([21, 20], 'c20');

            expect(ids()).toEqual([21, 20]);
        });

        it('still finds the gap after a failed attempt', () => {
            const { store, ids, answer, fail, receive, reconnect } = build();
            store.load();
            answer([9, 8], 'c8');

            reconnect();
            receive(event(21));
            fail();
            expect(store.isRefreshFailed()).toBe(true);
            expect(ids()).toEqual([21, 9, 8]);

            store.refresh();
            expect(store.isRefreshFailed()).toBe(false);
            answer([21, 20], 'c20');
            expect(ids()).toEqual([21, 20]);
        });

        it.each([false, true])('loads the first page again, failed before: %s', isFailed => {
            const { store, calls, ids, answer, fail, reconnect } = build();
            store.load();
            if (isFailed) {
                fail();
            }

            reconnect();
            expect(calls[0].response.observed).toBe(false);
            expect(store.status()).toBe(AgentActivityStatus.Loading);
            answer([9]);
            expect(ids()).toEqual([9]);
        });
    });
});
