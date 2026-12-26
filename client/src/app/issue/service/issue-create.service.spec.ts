import { Injector, runInInjectionContext } from '@angular/core';
import { Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Fixtures } from 'src/testing/fixtures';
import { IssueCreateRequest } from '../entity/issue-create-request.entity';
import { IssueCreateHost, IssueCreateService } from './issue-create.service';

describe('IssueCreateService', () => {
    let navigate: ReturnType<typeof vi.fn>;
    let service: IssueCreateService;

    beforeEach(() => {
        navigate = vi.fn().mockResolvedValue(true);
        const injector = Injector.create({
            providers: [{ provide: Router, useValue: { navigate } }]
        });
        service = runInInjectionContext(injector, () => new IssueCreateService());
    });

    function hostOf(idProject: number): IssueCreateHost & { opened: IssueCreateRequest[] } {
        const opened: IssueCreateRequest[] = [];
        return { opened, idProject: () => idProject, open: request => opened.push(request) };
    }

    it('hands the request to the host of the same project', () => {
        const host = hostOf(7);
        service.register(host);

        service.open({ idProject: 7 });

        expect(host.opened).toEqual([{ idProject: 7 }]);
        expect(navigate).not.toHaveBeenCalled();
    });

    it.each([
        ['there is no host', null],
        ['the host shows another project', 8]
    ])('goes to the address of a new task when %s', (_name, idProject) => {
        const host = idProject === null ? null : hostOf(idProject);
        if (host) {
            service.register(host);
        }

        service.open({ idProject: 7 });

        expect(host?.opened ?? []).toEqual([]);
        expect(navigate).toHaveBeenCalledWith(['/project', 7, 'issue', 0]);
    });

    it('keeps the source of a clone on the way through that address', () => {
        const cloneSource = Fixtures.issue({ idProject: 7 });
        service.open({ idProject: 7, cloneSource });

        service.queue(7);

        expect(service.takeQueued(7)).toEqual({ idProject: 7, cloneSource });
    });

    it('gives a queued request once and only to its project', () => {
        service.queue(7);

        expect(service.takeQueued(8)).toBeNull();
        expect(service.takeQueued(7)).toEqual({ idProject: 7 });
        expect(service.takeQueued(7)).toBeNull();
    });

    it('forgets the request when the user stays on the page', async () => {
        navigate.mockResolvedValue(false);
        service.open({ idProject: 7 });
        await Promise.resolve();

        expect(service.takeQueued(7)).toBeNull();
    });

    it('keeps a newer request when an older way to the dialog is cancelled', async () => {
        navigate.mockResolvedValueOnce(false);
        const cloneSource = Fixtures.issue({ idProject: 7 });
        service.open({ idProject: 7 });
        service.open({ idProject: 7, cloneSource });
        await Promise.resolve();

        expect(service.takeQueued(7)).toEqual({ idProject: 7, cloneSource });
    });

    it('forgets only the host that leaves', () => {
        const left = hostOf(7);
        const current = hostOf(7);
        service.register(left);
        service.register(current);
        service.unregister(left);

        service.open({ idProject: 7 });
        expect(current.opened).toHaveLength(1);

        service.unregister(current);
        service.open({ idProject: 7 });
        expect(current.opened).toHaveLength(1);
        expect(navigate).toHaveBeenCalledTimes(1);
    });
});
