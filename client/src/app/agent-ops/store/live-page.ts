import { DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subscription } from 'rxjs';
import { LivePageStatus } from '../constants/live-page-status.enum';
import { LivePageRes } from '../model/live-page.model';

export interface LivePageRules<T, M> {
    /** Loads the first page without a cursor. */
    loadPage$(cursor: string | null): Observable<LivePageRes<T>>;
    /** Adds a page from the server to the list, which is empty for the first page. */
    append(items: T[], page: LivePageRes<T>): T[];
    apply(items: T[], message: M): T[];
    /** Items to keep when the first page is loaded again, null to replace the whole list. */
    keepOlder?(items: T[], page: LivePageRes<T>): T[] | null;
}

/** A list loaded by pages that live messages change. */
export class LivePage<T, M> {
    private readonly rules: LivePageRules<T, M>;
    private readonly destroyRef = inject(DestroyRef);

    private readonly _items = signal<T[]>([]);
    private readonly _status = signal(LivePageStatus.Loading);
    private readonly _isLoadingMore = signal(false);
    private readonly _isMoreFailed = signal(false);
    private readonly _isRefreshFailed = signal(false);
    private readonly cursor = signal<string | null>(null);

    private firstRequest: Subscription | null = null;
    private moreRequest: Subscription | null = null;
    /** Messages received since the first page was last asked for. */
    private receivedFirst: M[] = [];
    /** Messages received since the next page was last asked for. */
    private receivedMore: M[] = [];

    public readonly items = this._items.asReadonly();
    public readonly status = this._status.asReadonly();
    public readonly isLoadingMore = this._isLoadingMore.asReadonly();
    public readonly isMoreFailed = this._isMoreFailed.asReadonly();
    public readonly isRefreshFailed = this._isRefreshFailed.asReadonly();
    public readonly hasMore = computed(() => this.cursor() !== null);

    public constructor(rules: LivePageRules<T, M>) {
        this.rules = rules;
    }

    public load(): void {
        this.cancelMore();
        this._items.set([]);
        this.cursor.set(null);
        this._status.set(LivePageStatus.Loading);
        this.loadFirst(page => this.replace(page));
    }

    /** Loads the first page again; the shown items stay until then. */
    public refresh(): void {
        if (this._status() !== LivePageStatus.Ready) {
            this.load();
            return;
        }
        this.loadFirst(page => {
            const older = this.rules.keepOlder?.(this._items(), page) ?? null;
            if (older === null) {
                this.replace(page);
            } else {
                this.show(this.rules.append(older, page), this.receivedFirst);
            }
        });
    }

    public loadMore(): void {
        const cursor = this.cursor();
        if (cursor === null || this._isLoadingMore()) {
            return;
        }
        this._isLoadingMore.set(true);
        this._isMoreFailed.set(false);
        this.receivedMore = [];
        this.moreRequest = this.rules
            .loadPage$(cursor)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: page => {
                    this.cursor.set(page.nextCursor);
                    this.show(this.rules.append(this._items(), page), this.receivedMore);
                    this._isLoadingMore.set(false);
                },
                error: () => {
                    this._isLoadingMore.set(false);
                    this._isMoreFailed.set(true);
                }
            });
    }

    public receive(message: M): void {
        if (this.firstRequest && !this.firstRequest.closed) {
            this.receivedFirst.push(message);
        }
        if (this._isLoadingMore()) {
            this.receivedMore.push(message);
        }
        if (this._status() === LivePageStatus.Ready) {
            this._items.update(items => this.rules.apply(items, message));
        }
    }

    private loadFirst(onLoaded: (page: LivePageRes<T>) => void): void {
        this.firstRequest?.unsubscribe();
        this.receivedFirst = [];
        this._isRefreshFailed.set(false);
        this.firstRequest = this.rules
            .loadPage$(null)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: page => {
                    onLoaded(page);
                    this._status.set(LivePageStatus.Ready);
                },
                error: () => {
                    if (this._status() === LivePageStatus.Ready) {
                        this._isRefreshFailed.set(true);
                    } else {
                        this._status.set(LivePageStatus.Failed);
                    }
                }
            });
    }

    private replace(page: LivePageRes<T>): void {
        this.cancelMore();
        this.cursor.set(page.nextCursor);
        this.show(this.rules.append([], page), this.receivedFirst);
    }

    /** The messages may be newer than the page they arrived before. */
    private show(items: T[], received: M[]): void {
        this._items.set(
            received.reduce((shown, message) => this.rules.apply(shown, message), items)
        );
    }

    private cancelMore(): void {
        this.moreRequest?.unsubscribe();
        this._isLoadingMore.set(false);
        this._isMoreFailed.set(false);
    }
}
