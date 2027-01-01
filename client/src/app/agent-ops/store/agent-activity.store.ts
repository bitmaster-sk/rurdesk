import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { AgentActivityApi } from '../api/agent-activity.api.service';
import { AgentActivityStatus } from '../constants/agent-activity-status.enum';
import { AgentActivityItem, AgentActivityPage } from '../model/agent-activity.model';
import { LivePage } from './live-page';

@Injectable()
export class AgentActivityStore {
    private readonly api = inject(AgentActivityApi);

    private readonly _filter = signal<number | null>(null);
    private readonly page = new LivePage<AgentActivityItem, AgentActivityItem>({
        loadPage$: cursor => this.api.loadPage$(this._filter(), cursor),
        append: (items, page) => AgentActivityStore.merge(items, page.items),
        apply: (items, item) => AgentActivityStore.merge([item], items),
        keepOlder: (items, page) => this.keepOlder(items, page)
    });

    /** Newest event before the connection was lost, undefined when nothing can be missing. */
    private idEventKnown: number | undefined;

    /** From the newest event. */
    public readonly items = this.page.items;
    public readonly status = this.page.status;
    /** Agent whose events are shown, null for all of them. */
    public readonly filter = this._filter.asReadonly();
    public readonly isLoadingMore = this.page.isLoadingMore;
    public readonly isMoreFailed = this.page.isMoreFailed;
    public readonly isRefreshFailed = this.page.isRefreshFailed;
    public readonly hasMore = this.page.hasMore;

    public constructor() {
        const destroyRef = inject(DestroyRef);
        const notices = inject(NoticeService);
        notices.agentActivity$
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(notice => this.receive(notice.payload));
        notices.opened$.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => this.refresh());
    }

    public load(): void {
        this.idEventKnown = undefined;
        this.page.load();
    }

    public filterBy(idUserAgent: number | null): void {
        this._filter.set(idUserAgent);
        this.load();
    }

    public loadMore(): void {
        this.page.loadMore();
    }

    /** Adds what the lost connection could not deliver; the shown events stay until then. */
    public refresh(): void {
        if (this.status() === AgentActivityStatus.Ready) {
            this.idEventKnown ??= this.items()[0]?.idEvent ?? 0;
        }
        this.page.refresh();
    }

    private receive(item: AgentActivityItem): void {
        const filter = this._filter();
        if (filter === null || item.idUserAgent === filter) {
            this.page.receive(item);
        }
    }

    /** Older rows stay only when no event can be missing between them and the page. */
    private keepOlder(
        items: AgentActivityItem[],
        page: AgentActivityPage
    ): AgentActivityItem[] | null {
        const idEventKnown = this.idEventKnown ?? 0;
        this.idEventKnown = undefined;
        const idEventOldest = page.items.at(-1)?.idEvent;
        if (
            page.nextCursor === null ||
            idEventOldest === undefined ||
            idEventOldest > idEventKnown
        ) {
            return null;
        }
        return items.filter(item => item.idEvent < idEventOldest);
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
