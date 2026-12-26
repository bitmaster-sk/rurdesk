import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateFn, Router, UrlTree } from '@angular/router';
import { IssueViewMode } from './constants/issue-view-modes.enum';
import { IssueCreateService } from './service/issue-create.service';
import { IssueLastViewStorage } from './util/issue-last-view.storage';

export abstract class IssueCreateGuard {
    /** Sends the address of a new task to the last view of the project, which opens the dialog.
     *  Guards run before resolvers, so the dialog, not this guard, checks the right to create. */
    public static readonly canActivate: CanActivateFn = (
        route: ActivatedRouteSnapshot
    ): UrlTree => {
        const router = inject(Router);
        const idProject = Number(route.paramMap.get('idProject'));
        inject(IssueCreateService).queue(idProject);
        const view = IssueLastViewStorage.load(idProject) ?? IssueViewMode.TABLE;
        return router.createUrlTree(['/project', idProject, 'issue', 'view', view]);
    };
}
