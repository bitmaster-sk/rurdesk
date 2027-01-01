import { Injector, runInInjectionContext } from '@angular/core';
import { NEVER, Subject } from 'rxjs';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeSubject } from 'src/app/shared/notice/constant/notice-subject.enum';
import { Notice } from 'src/app/shared/notice/model/notice.model';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { UserApi } from 'src/app/user/api/user.api.service';
import { AgentRunListApi } from '../api/agent-run-list.api.service';
import { LivePageStatus } from '../constants/live-page-status.enum';
import { RunState, RunView } from '../constants/run-list.enum';
import { RunFilter } from '../entity/run-filter.entity';
import {
    AgentRunListItem,
    AgentRunListNotice,
    AgentRunListPage
} from '../model/agent-run-list.model';
import { finishedRun, listedRun } from 'src/testing/agent-run-list.fixture';
import { AgentRunListStore } from './agent-run-list.store';

const ACTIVE: RunFilter = {
    view: RunView.Active,
    idUserAgent: null,
    idProject: null,
    state: null,
    kind: null
};
const FINISHED: RunFilter = { ...ACTIVE, view: RunView.Finished };

function build() {
    const calls: {
        filter: RunFilter;
        cursor: string | null;
        response: Subject<AgentRunListPage>;
    }[] = [];
    const agentRunList$ = new Subject<Notice<AgentRunListNotice>>();
    const opened$ = new Subject<void>();
    const loadPage$ = (filter: RunFilter, cursor: string | null) => {
        const response = new Subject<AgentRunListPage>();
        calls.push({ filter, cursor, response });
        return response;
    };
    const injector = Injector.create({
        providers: [
            { provide: AgentRunListApi, useValue: { loadPage$ } },
            { provide: NoticeService, useValue: { agentRunList$, opened$ } },
            { provide: UserApi, useValue: { load$: () => NEVER } }
        ]
    });
    const store = runInInjectionContext(injector, () => new AgentRunListStore());
    return {
        store,
        calls,
        ids: () => store.runs().map(run => run.idRun),
        receive: (...runs: AgentRunListItem[]) =>
            agentRunList$.next({
                subject: NoticeSubject.AgentRunList,
                action: NoticeAction.Update,
                payload: { runs, idsRemoved: [] }
            }),
        remove: (...idsRemoved: number[]) =>
            agentRunList$.next({
                subject: NoticeSubject.AgentRunList,
                action: NoticeAction.Update,
                payload: { runs: [], idsRemoved }
            }),
        reconnect: () => opened$.next(),
        answer: (items: AgentRunListItem[], nextCursor: string | null = null) => {
            const { response } = calls[calls.length - 1];
            response.next({ items, nextCursor });
            response.complete();
        },
        fail: () => calls[calls.length - 1].response.error(new Error('down'))
    };
}

describe('AgentRunListStore', () => {
    it('loads the first page of the view and adds the next ones', () => {
        const { store, calls, ids, answer } = build();
        store.show(ACTIVE);
        expect(calls[0]).toMatchObject({ filter: ACTIVE, cursor: null });
        answer([listedRun(9), listedRun(8)], 'c8');

        store.loadMore();
        expect(calls[1]).toMatchObject({ filter: ACTIVE, cursor: 'c8' });
        answer([listedRun(8, { issueTitle: 'newer' }), listedRun(7)]);
        expect(ids()).toEqual([9, 8, 7]);
        expect(store.runs()[1].issueTitle).toBe('newer');
        expect(store.hasMore()).toBe(false);
    });

    it('drops the old view when it changes', () => {
        const { store, calls, ids, answer } = build();
        store.show(ACTIVE);
        answer([listedRun(9)], 'c9');
        store.loadMore();
        store.show(FINISHED);
        expect(calls[1].response.observed).toBe(false);
        expect(calls[2]).toMatchObject({ filter: FINISHED, cursor: null });
        expect(ids()).toEqual([]);
        expect(store.status()).toBe(LivePageStatus.Loading);
    });

    it('writes a changed run without any request', () => {
        const { store, calls, ids, answer, receive, remove } = build();
        store.show(ACTIVE);
        answer([listedRun(9), listedRun(7)]);

        receive(listedRun(8), listedRun(7, { issueTitle: 'renamed' }));
        expect(ids()).toEqual([9, 8, 7]);
        expect(store.runs()[2].issueTitle).toBe('renamed');

        receive(finishedRun(9, '2026-12-30T11:00:00Z'));
        expect(ids()).toEqual([8, 7]);
        remove(7, 55);
        expect(ids()).toEqual([8]);
        expect(calls).toHaveLength(1);
    });

    it('groups active runs by the state and moves a run whose state changed', () => {
        const { store, ids, answer, receive } = build();
        store.show(ACTIVE);
        answer([
            listedRun(2, { state: 'working' }),
            listedRun(6, { state: 'queued' }),
            listedRun(9),
            listedRun(8)
        ]);
        receive(listedRun(1, { state: 'closed' }), listedRun(10, { state: 'paused' }));
        receive(listedRun(8, { state: 'working' }), listedRun(7, { state: 'queued' }));
        expect(ids()).toEqual([8, 2, 7, 6, 9, 10, 1]);
    });

    it('compares the state with the end of the loaded rows', () => {
        const { store, ids, answer, receive } = build();
        store.show(ACTIVE);
        answer([listedRun(3, { state: 'working' }), listedRun(5, { state: 'queued' })], 'c5');
        receive(
            listedRun(9),
            listedRun(1, { state: 'working' }),
            listedRun(4, { state: 'queued' })
        );
        expect(ids()).toEqual([3, 1, 5]);
        receive(listedRun(3));
        expect(ids()).toEqual([1, 5]);
    });

    it('orders finished runs by the time as a number', () => {
        const { store, ids, answer, receive } = build();
        store.show(FINISHED);
        answer([
            finishedRun(3, '2026-12-30T11:00:00.5Z'),
            finishedRun(9, '2026-12-30T11:00:00Z'),
            finishedRun(8, '2026-12-30T11:00:00Z')
        ]);
        receive(finishedRun(4, '2026-12-30T11:00:00.25Z'));
        receive(finishedRun(10, '2026-12-30T11:00:00Z'));
        expect(ids()).toEqual([3, 4, 10, 9, 8]);

        receive(listedRun(4));
        expect(ids()).toEqual([3, 10, 9, 8]);
    });

    it('leaves a run behind the loaded rows for the next page', () => {
        const { store, ids, answer, receive, remove } = build();
        store.show(ACTIVE);
        answer([listedRun(9), listedRun(8)], 'c8');
        receive(listedRun(5));
        expect(ids()).toEqual([9, 8]);

        remove(8);
        receive(listedRun(8), listedRun(7));
        expect(ids()).toEqual([9, 8]);

        store.loadMore();
        answer([listedRun(7), listedRun(5)]);
        receive(listedRun(2));
        expect(ids()).toEqual([9, 8, 7, 5, 2]);
    });

    it('keeps the end of the loaded rows when all of them are gone', () => {
        const { store, ids, answer, receive, remove } = build();
        store.show(ACTIVE);
        answer([listedRun(9), listedRun(8)], 'c8');
        remove(9, 8);
        expect(ids()).toEqual([]);
        expect(store.hasMore()).toBe(true);
        receive(listedRun(4), listedRun(12));
        expect(ids()).toEqual([12]);
    });

    it('prefers a message received during a load', () => {
        const { store, ids, answer, receive, remove } = build();
        store.show(ACTIVE);
        receive(listedRun(9, { issueTitle: 'message' }));
        answer([listedRun(9), listedRun(8)], 'c8');
        expect(store.runs()[0].issueTitle).toBe('message');

        store.loadMore();
        remove(7);
        answer([listedRun(7), listedRun(6)]);
        expect(ids()).toEqual([9, 8, 6]);
    });

    it('compares a changed run with the filter', () => {
        const { store, calls, ids, answer, receive } = build();
        store.show({ ...ACTIVE, state: RunState.Waiting, idUserAgent: 5 });
        answer([listedRun(9)]);
        receive(listedRun(9, { state: 'working' }), listedRun(8), listedRun(7, { idUserAgent: 6 }));
        expect(ids()).toEqual([8]);
        receive(listedRun(9));
        expect(ids()).toEqual([9, 8]);
        expect(calls).toHaveLength(1);
    });

    it('replaces the list after the connection comes back', () => {
        const { store, ids, answer, reconnect, fail } = build();
        store.show(ACTIVE);
        answer([listedRun(9), listedRun(8)], 'c8');
        reconnect();
        fail();
        expect(ids()).toEqual([9, 8]);
        expect(store.isRefreshFailed()).toBe(true);

        store.refresh();
        answer([listedRun(11)]);
        expect(ids()).toEqual([11]);
        expect(store.hasMore()).toBe(false);
    });

    it('loads nothing when the connection opens before a view is chosen', () => {
        const { calls, reconnect } = build();
        reconnect();
        expect(calls).toHaveLength(0);
    });
});
