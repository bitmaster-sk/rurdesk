import { Injector, runInInjectionContext } from '@angular/core';
import { Subject } from 'rxjs';
import { LivePageStatus } from '../constants/live-page-status.enum';
import { LivePageRes } from '../model/live-page.model';
import { LivePage } from './live-page';

interface Message {
    add?: number;
    remove?: number;
}

function build(keepOlder?: (items: number[], page: LivePageRes<number>) => number[] | null) {
    const calls: { cursor: string | null; response: Subject<LivePageRes<number>> }[] = [];
    const page = runInInjectionContext(
        Injector.create({ providers: [] }),
        () =>
            new LivePage<number, Message>({
                loadPage$: cursor => {
                    const response = new Subject<LivePageRes<number>>();
                    calls.push({ cursor, response });
                    return response;
                },
                append: (items, { items: next }) => [...new Set([...items, ...next])],
                apply: (items, { add, remove }) => [
                    ...(add === undefined || items.includes(add) ? [] : [add]),
                    ...items.filter(item => item !== remove)
                ],
                keepOlder
            })
    );
    const answer = (items: number[], nextCursor: string | null = null, call = calls.length - 1) => {
        calls[call].response.next({ items, nextCursor });
        calls[call].response.complete();
    };
    const fail = () => calls[calls.length - 1].response.error(new Error('down'));
    return { page, calls, answer, fail };
}

describe('LivePage', () => {
    it('applies the messages received while the first page was loading', () => {
        const { page, answer } = build();
        page.load();
        page.receive({ remove: 8 });
        page.receive({ add: 10 });
        expect(page.items()).toEqual([]);

        answer([9, 8]);
        expect(page.items()).toEqual([10, 9]);
        expect(page.status()).toBe(LivePageStatus.Ready);
    });

    it('applies the messages received while the next page was loading once more', () => {
        const { page, answer } = build();
        page.load();
        answer([9], 'c9');
        page.receive({ remove: 7 });
        page.loadMore();
        page.receive({ remove: 8 });

        answer([8, 7]);
        expect(page.items()).toEqual([9, 7]);
        expect(page.hasMore()).toBe(false);
    });

    it('replaces the list after a lost connection', () => {
        const { page, calls, answer } = build();
        page.load();
        answer([9, 8], 'c8');
        page.loadMore();
        answer([7], 'c7');
        page.loadMore();

        page.refresh();
        expect(page.items()).toEqual([9, 8, 7]);
        answer([11, 10], 'c10');
        expect(page.items()).toEqual([11, 10]);
        expect(calls[2].response.observed).toBe(false);
        expect(page.isLoadingMore()).toBe(false);
        page.loadMore();
        expect(calls.at(-1)?.cursor).toBe('c10');
    });

    it('keeps the older rows and the next page when nothing can be missing between them', () => {
        const { page, calls, answer } = build(items => items.filter(item => item < 9));
        page.load();
        answer([9, 8], 'c8');

        page.refresh();
        page.receive({ add: 12 });
        answer([10, 9], 'c9');
        expect(page.items()).toEqual([12, 8, 10, 9]);
        page.loadMore();
        expect(calls.at(-1)?.cursor).toBe('c8');
    });

    it('keeps the rows and says so when the refresh fails', () => {
        const { page, answer, fail } = build();
        page.load();
        answer([9]);
        page.refresh();
        fail();
        expect(page.items()).toEqual([9]);
        expect(page.status()).toBe(LivePageStatus.Ready);
        expect(page.isRefreshFailed()).toBe(true);

        page.refresh();
        expect(page.isRefreshFailed()).toBe(false);
    });

    it('loads from the start when the first page has not arrived', () => {
        const { page, calls, fail } = build();
        page.load();
        fail();
        expect(page.status()).toBe(LivePageStatus.Failed);

        page.refresh();
        expect(page.status()).toBe(LivePageStatus.Loading);
        expect(calls).toHaveLength(2);
    });

    it('offers the next page again after it failed', () => {
        const { page, answer, fail } = build();
        page.load();
        answer([9], 'c9');
        page.loadMore();
        fail();
        expect(page.isMoreFailed()).toBe(true);
        expect(page.items()).toEqual([9]);

        page.loadMore();
        expect(page.isMoreFailed()).toBe(false);
        answer([8]);
        expect(page.items()).toEqual([9, 8]);
    });
});
