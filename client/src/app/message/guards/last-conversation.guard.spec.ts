import { Injector, runInInjectionContext, signal } from '@angular/core';
import {
    ActivatedRouteSnapshot,
    CanActivateFn,
    Router,
    RouterStateSnapshot
} from '@angular/router';
import { Observable, firstValueFrom, isObservable, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { ProjectApi } from 'src/app/project/api/project.api.service';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { Project } from 'src/app/project/model/project.model';
import { LastConversationGuard } from './last-conversation.guard';

interface Context {
    readonly idProject?: number | null;
    readonly projects?: Project[];
    readonly isPhone?: boolean;
}

/** What the guard answers: a URL to go to instead, or whether to go on. */
async function answer(
    guard: CanActivateFn,
    { idProject = null, projects = [], isPhone = false }: Context
): Promise<string | boolean> {
    const injector = Injector.create({
        providers: [
            { provide: Router, useValue: { parseUrl: (url: string) => url } },
            {
                provide: ProjectContextStore,
                useValue: { idProject: signal(idProject) }
            },
            { provide: ProjectApi, useValue: { load$: () => of(projects) } },
            { provide: UiViewportService, useValue: { isPhone: signal(isPhone) } }
        ]
    });
    const result = runInInjectionContext(injector, () =>
        guard({} as unknown as ActivatedRouteSnapshot, {} as unknown as RouterStateSnapshot)
    ) as unknown as string | boolean | Observable<string>;
    return isObservable(result) ? firstValueFrom(result) : result;
}

/** The URL the guard sends `/message` to. */
function target(idProject: number | null, projects: Project[] = []): Promise<string | boolean> {
    return answer(LastConversationGuard.canActivate, { idProject, projects });
}

describe('LastConversationGuard', () => {
    let saved: Map<string, string>;

    beforeEach(() => {
        saved = new Map();
        vi.stubGlobal('localStorage', {
            getItem: (key: string) => saved.get(key) ?? null,
            setItem: (key: string, value: string) => saved.set(key, value)
        });
    });

    afterEach(() => vi.unstubAllGlobals());

    it('opens the chat the user opened last', async () => {
        LastConversationGuard.save('/message/12/1/view');

        expect(await target(4)).toBe('/message/12/1/view');
    });

    it("opens the side menu's project chat without a saved one", async () => {
        expect(await target(4)).toBe('/message/4/3/view');
    });

    it('opens the first project chat without any project in context', async () => {
        expect(await target(null, [{ idProject: 9, name: 'Apollo', color: '' }])).toBe(
            '/message/9/3/view'
        );
        expect(await target(null)).toBe('/');
    });

    it('opens the list on a phone, whatever chat was last', async () => {
        LastConversationGuard.save('/message/12/1/view');

        expect(
            await answer(LastConversationGuard.canActivate, { idProject: 4, isPhone: true })
        ).toBe('/message/list');
    });

    it('lets a phone into the list and sends a wider screen to the last chat', async () => {
        const list = LastConversationGuard.canActivateList;

        expect(await answer(list, { isPhone: true })).toBe(true);
        expect(await answer(list, { isPhone: false })).toBe('/message');
    });

    it('falls through when the storage is broken or holds something else', async () => {
        saved.set('message.lastConversation', 'javascript:alert(1)');
        expect(await target(4)).toBe('/message/4/3/view');

        vi.stubGlobal('localStorage', {
            getItem: () => {
                throw new Error('denied');
            },
            setItem: () => {
                throw new Error('denied');
            }
        });
        LastConversationGuard.save('/message/12/1/view');
        expect(await target(4)).toBe('/message/4/3/view');
    });
});
