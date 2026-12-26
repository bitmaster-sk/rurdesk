import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { IssueCreateRequest } from '../entity/issue-create-request.entity';

/** A page that shows the new-task dialog. */
export interface IssueCreateHost {
    idProject(): number | null;
    open(request: IssueCreateRequest): void;
}

/** Opens the new-task dialog from anywhere in the app. */
@Injectable({ providedIn: 'root' })
export class IssueCreateService {
    private readonly router = inject(Router);

    private host: IssueCreateHost | null = null;
    private queued: IssueCreateRequest | null = null;

    public register(host: IssueCreateHost): void {
        this.host = host;
    }

    public unregister(host: IssueCreateHost): void {
        if (this.host === host) {
            this.host = null;
        }
    }

    /** Opens the dialog on this page, or on the task list when this page has none. */
    public open(request: IssueCreateRequest): void {
        if (this.host?.idProject() === request.idProject) {
            this.host.open(request);
            return;
        }
        this.queued = request;
        void this.router
            .navigate(['/project', request.idProject, 'issue', 0])
            .then(hasLeft => this.forgetRefused(request, hasLeft));
    }

    /** Keeps a request for the page the user is being sent to. */
    public queue(idProject: number): void {
        if (this.queued?.idProject !== idProject) {
            this.queued = { idProject };
        }
    }

    public takeQueued(idProject: number): IssueCreateRequest | null {
        const request = this.queued;
        if (request?.idProject !== idProject) {
            return null;
        }
        this.queued = null;
        return request;
    }

    /** The user may stay on the page to finish what they write there. */
    private forgetRefused(request: IssueCreateRequest, hasLeft: boolean | null): void {
        if (hasLeft === false && this.queued === request) {
            this.queued = null;
        }
    }
}
