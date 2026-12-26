import { Injectable, inject } from '@angular/core';
import { Observable, map, tap } from 'rxjs';
import { RequestContext } from 'src/app/core/request-context';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { IssueRelationApi } from '../api/issue-relation.api.service';
import { IssueRelationType } from '../constants/issue-relation-type.enum';
import { RelationKind } from '../constants/relation-kind.enum';
import { RelationLink } from '../entity/relation-link.entity';
import { CreateIssueRelationDto, ReadIssueRelationDto } from '../model/issue-relation.model';

/** Links tasks and tells the open views; the caller shows why a link was refused. */
@Injectable({ providedIn: 'root' })
export class IssueRelationLinkService {
    private readonly api = inject(IssueRelationApi);
    private readonly notice = inject(NoticeService);

    public link$(link: RelationLink): Observable<void> {
        switch (link.kind) {
            case RelationKind.Parent:
                return this.setParent$(link, link.idOpen, link.idOther);
            case RelationKind.Child:
                return this.setParent$(link, link.idOther, link.idOpen);
            case RelationKind.ScheduledBy:
                return this.insert$(link, link.idOther, link.idOpen);
            default:
                return this.insert$(link, link.idOpen, link.idOther);
        }
    }

    public unlink$(relation: ReadIssueRelationDto, idOpen: number): Observable<void> {
        return this.api
            .delete$(relation.idProject, idOpen, relation.idIssueRelation)
            .pipe(tap(() => this.notice.emitRelation([relation], NoticeAction.Delete)));
    }

    private setParent$(link: RelationLink, idChild: number, idParent: number): Observable<void> {
        const { idProject, remainingWork } = link;
        return this.api
            .setParent$(
                idProject,
                idChild,
                { idParent, ...(remainingWork ? { remainingWork } : {}) },
                RequestContext.disableErrorToast()
            )
            .pipe(map(res => this.notice.emitRelation(res.relations, NoticeAction.Create)));
    }

    private insert$(link: RelationLink, idFrom: number, idTo: number): Observable<void> {
        return this.api
            .insert$(
                link.idProject,
                idFrom,
                this.toDto(link, idTo),
                RequestContext.disableErrorToast()
            )
            .pipe(map(relations => this.notice.emitRelation(relations, NoticeAction.Create)));
    }

    private toDto(link: RelationLink, idIssuePublicTo: number): CreateIssueRelationDto {
        switch (link.kind) {
            case RelationKind.Duplicates:
                return { idIssuePublicTo, relationType: IssueRelationType.Duplicates };
            case RelationKind.RelatesTo:
                return { idIssuePublicTo, relationType: IssueRelationType.RelatesTo };
            default:
                return {
                    idIssuePublicTo,
                    relationType: IssueRelationType.Schedule,
                    relationSubType: link.subType,
                    ...(link.lagMinutes ? { lagMinutes: link.lagMinutes } : {})
                };
        }
    }
}
