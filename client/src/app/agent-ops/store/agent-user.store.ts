import { DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { User } from 'src/app/auth/model/user.model';
import { UserApi } from 'src/app/user/api/user.api.service';

/** The users whose names a list shows. */
export class AgentUserStore {
    private readonly userApi = inject(UserApi);
    private readonly destroyRef = inject(DestroyRef);

    private readonly users = signal<User[] | null>(null);
    private readonly _isFailed = signal(false);
    private request: Subscription | null = null;
    private readonly idsNamed = new Set<number>();
    /** Unknown users that were already loaded for. */
    private readonly idsRequested = new Set<number>();

    public readonly known = computed(() => this.users() ?? []);
    public readonly isLoaded = computed(() => this.users() !== null);
    public readonly isFailed = this._isFailed.asReadonly();

    public load(): void {
        this.request?.unsubscribe();
        this._isFailed.set(false);
        this.request = this.userApi
            .load$()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: users => {
                    this.users.set(users);
                    this.loadUnknown();
                },
                error: () => this._isFailed.set(true)
            });
    }

    /** Loads the users again when a name is missing, at most once for each of them. */
    public loadNames(ids: number[]): void {
        ids.forEach(id => this.idsNamed.add(id));
        this.loadUnknown();
    }

    private loadUnknown(): void {
        const users = this.users();
        if (users === null) {
            return;
        }
        const idsKnown = new Set([...users.map(user => user.idUser), ...this.idsRequested]);
        const idsUnknown = [...this.idsNamed].filter(id => !idsKnown.has(id));
        if (idsUnknown.length > 0) {
            idsUnknown.forEach(id => this.idsRequested.add(id));
            this.load();
        }
    }
}
