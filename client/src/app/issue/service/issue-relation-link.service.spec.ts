import { Injector } from '@angular/core';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SILENCE_ERROR_TOAST } from 'src/app/core/request-context';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { Fixtures } from 'src/testing/fixtures';
import { IssueRelationApi } from '../api/issue-relation.api.service';
import { IssueRelationSubType } from '../constants/issue-relation-subtype.enum';
import { IssueRelationType } from '../constants/issue-relation-type.enum';
import { RelationKind } from '../constants/relation-kind.enum';
import { IssueRelationLinkService } from './issue-relation-link.service';

describe('IssueRelationLinkService', () => {
    const created = [Fixtures.relation({ idIssueRelation: 9 })];
    const api = { insert$: vi.fn(), setParent$: vi.fn(), delete$: vi.fn() };
    const notice = { emitRelation: vi.fn() };
    let service: IssueRelationLinkService;

    const link = (kind: RelationKind, extra = {}) =>
        service.link$({ idProject: 1, idOpen: 10, idOther: 20, kind, ...extra });

    beforeEach(() => {
        vi.resetAllMocks();
        api.insert$.mockReturnValue(of(created));
        api.setParent$.mockReturnValue(of({ relations: created, idRelationRemoved: null }));
        api.delete$.mockReturnValue(of(undefined));
        service = Injector.create({
            providers: [
                IssueRelationLinkService,
                { provide: IssueRelationApi, useValue: api },
                { provide: NoticeService, useValue: notice }
            ]
        }).get(IssueRelationLinkService);
    });

    it('sets the other task as the parent', () => {
        link(RelationKind.Parent).subscribe();
        expect(api.setParent$.mock.calls[0].slice(0, 3)).toEqual([1, 10, { idParent: 20 }]);
    });

    it('sets the open task as the parent of a subtask and sends the remaining work', () => {
        const remainingWork = { title: 't', description: 'd' };
        link(RelationKind.Child, { remainingWork }).subscribe();
        expect(api.setParent$.mock.calls[0].slice(0, 3)).toEqual([
            1,
            20,
            { idParent: 10, remainingWork }
        ]);
    });

    it.each([
        [RelationKind.ScheduledBy, 20, 10],
        [RelationKind.Schedules, 10, 20]
    ])('keeps the direction of "%s"', (kind, from, to) => {
        link(kind, { subType: IssueRelationSubType.StartToStart, lagMinutes: 60 }).subscribe();
        expect(api.insert$.mock.calls[0].slice(0, 3)).toEqual([
            1,
            from,
            {
                idIssuePublicTo: to,
                relationType: IssueRelationType.Schedule,
                relationSubType: IssueRelationSubType.StartToStart,
                lagMinutes: 60
            }
        ]);
    });

    it.each([
        [RelationKind.Duplicates, IssueRelationType.Duplicates],
        [RelationKind.RelatesTo, IssueRelationType.RelatesTo]
    ])('sends "%s" without a link and a lag', (kind, relationType) => {
        link(kind, { subType: IssueRelationSubType.StartToStart, lagMinutes: 60 }).subscribe();
        expect(api.insert$.mock.calls[0].slice(0, 3)).toEqual([
            1,
            10,
            { idIssuePublicTo: 20, relationType }
        ]);
    });

    it('tells the open views about the new relation', () => {
        link(RelationKind.RelatesTo).subscribe();
        expect(notice.emitRelation).toHaveBeenCalledExactlyOnceWith(created, NoticeAction.Create);
    });

    it.each([RelationKind.Parent, RelationKind.RelatesTo])(
        'leaves the message of a failed "%s" to the caller',
        kind => {
            const failure = throwError(() => new Error('409'));
            api.setParent$.mockReturnValue(failure);
            api.insert$.mockReturnValue(failure);
            const onError = vi.fn();
            link(kind).subscribe({ error: onError });

            const [call] = [...api.setParent$.mock.calls, ...api.insert$.mock.calls];
            expect(call[3].get(SILENCE_ERROR_TOAST)).toBe(true);
            expect(onError).toHaveBeenCalledOnce();
            expect(notice.emitRelation).not.toHaveBeenCalled();
        }
    );

    it('removes a relation and tells the open views', () => {
        const relation = Fixtures.relation({ idIssueRelation: 7, idProject: 1 });
        service.unlink$(relation, 10).subscribe();
        expect(api.delete$).toHaveBeenCalledExactlyOnceWith(1, 10, 7);
        expect(notice.emitRelation).toHaveBeenCalledExactlyOnceWith(
            [relation],
            NoticeAction.Delete
        );
    });
});
