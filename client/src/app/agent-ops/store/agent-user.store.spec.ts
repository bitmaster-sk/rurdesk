import { Injector, runInInjectionContext } from '@angular/core';
import { Observable, of, throwError } from 'rxjs';
import { User } from 'src/app/auth/model/user.model';
import { UserApi } from 'src/app/user/api/user.api.service';
import { AgentUserStore } from './agent-user.store';

function build(users$: () => Observable<User[]>) {
    const load$ = vi.fn(users$);
    const injector = Injector.create({ providers: [{ provide: UserApi, useValue: { load$ } }] });
    return { store: runInInjectionContext(injector, () => new AgentUserStore()), load$ };
}

const users = (...ids: number[]) => ids.map(idUser => ({ idUser })) as User[];

describe('AgentUserStore', () => {
    it('loads again for an unknown user, once for each of them', () => {
        const answers = [users(1), users(1, 2), users(1, 2)];
        const { store, load$ } = build(() => of(answers.shift()!));
        store.loadNames([1]);
        expect(load$).not.toHaveBeenCalled();

        store.load();
        store.loadNames([1]);
        expect(load$).toHaveBeenCalledTimes(1);
        store.loadNames([2, 3]);
        expect(load$).toHaveBeenCalledTimes(2);
        store.loadNames([2, 3]);
        expect(load$).toHaveBeenCalledTimes(2);
        expect(store.known().map(user => user.idUser)).toEqual([1, 2]);
    });

    it('loads again after the first load for a user named before it', () => {
        const answers = [users(1), users(1, 2)];
        const { store, load$ } = build(() => of(answers.shift()!));
        store.loadNames([2]);
        store.load();
        expect(load$).toHaveBeenCalledTimes(2);
        expect(store.known()).toHaveLength(2);
    });

    it('tells a failure and forgets it with the next load', () => {
        let isDown = true;
        const { store } = build(() =>
            isDown ? throwError(() => new Error('down')) : of(users(1))
        );
        store.load();
        expect(store.isFailed()).toBe(true);
        expect(store.isLoaded()).toBe(false);

        isDown = false;
        store.load();
        expect(store.isFailed()).toBe(false);
        expect(store.isLoaded()).toBe(true);
    });
});
