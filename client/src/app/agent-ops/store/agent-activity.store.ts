import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { AgentActivityApi } from '../api/agent-activity.api.service';
import { AgentActivityStatus } from '../constants/agent-activity-status.enum';
import { AgentActivityItem, AgentActivityPage } from '../model/agent-activity.model';

@Injectable()
export class AgentActivityStore {
    private readonly api = inject(AgentActivityApi);
    private readonly destroyRef = inject(DestroyRef);

    private readonly _items = signal<AgentActivityItem[]>([]);
    private readonly _status = signal(AgentActivityStatus.Loading);
    private readonly _filter = signal<number | null>(null);
    private readonly _isLoadingMore = signal(false);
    private readonly _isMoreFailed = signal(false);
    private readonly _isRefreshFailed = signal(false);
    private readonly cursor = signal<string | null>(null);

    private firstRequest: Subscription | null = null;
    private moreRequest: Subscription | null = null;
    /** Events received since the first page was last asked for. */
    private received: AgentActivityItem[] = [];
    /** Newest event before the connection was lost, undefined when nothing can be missing. */
    private idEventKnown: number | undefined;

    /** From the newest event. */
    public readonly items = this._items.asReadonly();
    public readonly status = this._status.asReadonly();
    /** Agent whose events are shown, null for all of them. */
    public readonly filter = this._filter.asReadonly();
    public readonly isLoadingMore = this._isLoadingMore.asReadonly();
    public readonly isMoreFailed = this._isMoreFailed.asReadonly();
    public readonly isRefreshFailed = this._isRefreshFailed.asReadonly();
    public readonly hasMore = computed(() => this.cursor() !== null);

    public constructor() {
        const notices = inject(NoticeService);
        notices.agentActivity$
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(notice => this.receive(notice.payload));
        notices.opened$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.refresh());
    }

    public load(): void {
        this.cancelMore();
        this._items.set([]);
        this.cursor.set(null);
        this.idEventKnown = undefined;
        this._status.set(AgentActivityStatus.Loading);
        this.loadFirst(page => this.replace(page));
    }

    public filterBy(idUserAgent: number | null): void {
        this._filter.set(idUserAgent);
        this.load();
    }

    public loadMore(): void {
        const cursor = this.cursor();
        if (cursor === null || this._isLoadingMore()) {
            return;
        }
        this._isLoadingMore.set(true);
        this._isMoreFailed.set(false);
        this.moreRequest = this.api
            .loadPage$(this._filter(), cursor)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: page => {
                    this._items.update(items => AgentActivityStore.merge(items, page.items));
                    this.cursor.set(page.nextCursor);
                    this._isLoadingMore.set(false);
                },
                error: () => {
                    this._isLoadingMore.set(false);
                    this._isMoreFailed.set(true);
                }
            });
    }

    /** Adds what the lost connection could not deliver; the shown events stay until then. */
    public refresh(): void {
        if (this._status() !== AgentActivityStatus.Ready) {
            this.load();
            return;
        }
        this.idEventKnown ??= this._items()[0]?.idEvent ?? 0;
        this.loadFirst(page => this.join(page));
    }

    private loadFirst(onLoaded: (page: AgentActivityPage) => void): void {
        this.firstRequest?.unsubscribe();
        this.received = [];
        this._isRefreshFailed.set(false);
        this.firstRequest = this.api
            .loadPage$(this._filter(), null)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: page => {
                    onLoaded(page);
                    this.idEventKnown = undefined;
                    this._status.set(AgentActivityStatus.Ready);
                },
                error: () => {
                    if (this._status() === AgentActivityStatus.Ready) {
                        this._isRefreshFailed.set(true);
                    } else {
                        this._status.set(AgentActivityStatus.Failed);
                    }
                }
            });
    }

    private receive(item: AgentActivityItem): void {
        const filter = this._filter();
        if (filter !== null && item.idUserAgent !== filter) {
            return;
        }
        this.received.push(item);
        if (this._status() === AgentActivityStatus.Ready) {
            this._items.update(items => AgentActivityStore.merge([item], items));
        }
    }

    private replace(page: AgentActivityPage): void {
        this.cancelMore();
        this._items.set(AgentActivityStore.merge(this.received, page.items));
        this.cursor.set(page.nextCursor);
    }

    /** Older rows stay only when no event can be missing between them and the page. */
    private join(page: AgentActivityPage): void {
        const idEventOldest = page.items.at(-1)?.idEvent;
        if (
            page.nextCursor === null ||
            idEventOldest === undefined ||
            idEventOldest > (this.idEventKnown ?? 0)
        ) {
            this.replace(page);
            return;
        }
        const older = this._items().filter(item => item.idEvent < idEventOldest);
        this._items.set(AgentActivityStore.merge([...older, ...this.received], page.items));
    }

    private cancelMore(): void {
        this.moreRequest?.unsubscribe();
        this._isLoadingMore.set(false);
        this._isMoreFailed.set(false);
    }

    /** An event that is in both lists is taken from the preferred one. */
    private static merge(
        items: AgentActivityItem[],
        preferred: AgentActivityItem[]
    ): AgentActivityItem[] {
        const byId = new Map([...items, ...preferred].map(item => [item.idEvent, item]));
        return [...byId.values()].sort((a, b) => b.idEvent - a.idEvent);
    }
}
