import { Injectable, inject } from '@angular/core';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { AclStore } from 'src/app/project/store/acl.store';
import { ReportSummary } from '../model/report.model';

@Injectable({ providedIn: 'root' })
export class ReportAccessService {
    private readonly user = inject(AuthStore).user;
    private readonly acl = inject(AclStore);

    public isAuthor({ createBy }: ReportSummary): boolean {
        return this.user()?.idUser === createBy;
    }

    /** The author changes the report; an owner of the project only while it is shared. */
    public canManage(report: ReportSummary): boolean {
        return this.isAuthor(report) || (report.isShared && this.acl.canUpdateProject());
    }
}
