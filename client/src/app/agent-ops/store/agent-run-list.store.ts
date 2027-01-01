import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { AgentRunListApi } from '../api/agent-run-list.api.service';
import { RUN_STATES, RunView } from '../constants/run-list.enum';
import { RunFilterConverter } from '../converter/run-filter.converter';
import { RunFilter } from '../entity/run-filter.entity';
import {
    AgentRunListItem,
    AgentRunListNotice,
    AgentRunListPage
} from '../model/agent-run-list.model';
import { AgentUserStore } from './agent-user.store';
import { LivePage } from './live-page';

const ALL_ACTIVE: RunFilter = {
    view: RunView.Active,
    idUserAgent: null,
    idProject: null,
    state: null,
    kind: null
};

@Injectable()
export class AgentRunListStore {
    private readonly api = inject(AgentRunListApi);

    private readonly _filter = signal<RunFilter>(ALL_ACTIVE);
    private readonly page = new LivePage<AgentRunListItem, AgentRunListNotice>({
        loadPage$: cursor => this.api.loadPage$(this._filter(), cursor),
        append: (runs, page) => this.append(runs, page),
        apply: (runs, notice) => this.apply(runs, notice)
    });

    private isStarted = false;
    /** The last run the server sent; runs behind it come with the next page. */
    private lastLoaded: AgentRunListItem | undefined;

    public readonly users = new AgentUserStore();

    public readonly filter = this._filter.asReadonly();
    /** Active runs by their state, then from the newest one; finished runs from the last finished one. */
    public readonly runs = this.page.items;
    public readonly status = this.page.status;
    public readonly isLoadingMore = this.page.isLoadingMore;
    public readonly isMoreFailed = this.page.isMoreFailed;
    public readonly isRefreshFailed = this.page.isRefreshFailed;
    public readonly hasMore = this.page.hasMore;

    public constructor() {
        const destroyRef = inject(DestroyRef);
        const notices = inject(NoticeService);
        notices.agentRunList$
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(notice => this.page.receive(notice.payload));
        notices.opened$.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => this.refresh());
    }

    public show(filter: RunFilter): void {
        this._filter.set(filter);
        this.load();
    }

    public load(): void {
        this.isStarted = true;
        this.page.load();
    }

    public loadMore(): void {
        this.page.loadMore();
    }

    /** Replaces the list; the shown runs stay until then. */
    public refresh(): void {
        if (this.isStarted) {
            this.page.refresh();
        }
    }

    private append(runs: AgentRunListItem[], page: AgentRunListPage): AgentRunListItem[] {
        this.lastLoaded = page.items.at(-1);
        const idsNew = new Set(page.items.map(run => run.idRun));
        return this.sort([...runs.filter(run => !idsNew.has(run.idRun)), ...page.items]);
    }

    private apply(runs: AgentRunListItem[], notice: AgentRunListNotice): AgentRunListItem[] {
        const idsChanged = new Set([...notice.idsRemoved, ...notice.runs.map(run => run.idRun)]);
        return this.sort([
            ...runs.filter(run => !idsChanged.has(run.idRun)),
            ...notice.runs.filter(
                run => RunFilterConverter.matches(run, this._filter()) && this.isLoaded(run)
            )
        ]);
    }

    /** Whether the run belongs among the pages that are already loaded. */
    private isLoaded(run: AgentRunListItem): boolean {
        return (
            !this.hasMore() ||
            this.lastLoaded === undefined ||
            AgentRunListStore.compare(run, this.lastLoaded) <= 0
        );
    }

    private sort(runs: AgentRunListItem[]): AgentRunListItem[] {
        return runs.sort((a, b) => AgentRunListStore.compare(a, b));
    }

    /** The order of the server: finished runs by the end, active runs by the state, then from the newest run. */
    private static compare(a: AgentRunListItem, b: AgentRunListItem): number {
        const finishedAt = (run: AgentRunListItem): number =>
            run.finishedAt === null ? 0 : new Date(run.finishedAt).getTime();
        // All finished runs have the same rank.
        const rank = (run: AgentRunListItem): number =>
            RUN_STATES[RunView.Active].findIndex((state: string) => state === run.state);
        return finishedAt(b) - finishedAt(a) || rank(a) - rank(b) || b.idRun - a.idRun;
    }
}
