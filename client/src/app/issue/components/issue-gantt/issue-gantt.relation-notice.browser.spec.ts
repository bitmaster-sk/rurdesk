import { beforeEach, describe, expect, it } from 'vitest';
import { Subject } from 'rxjs';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { Fixtures } from 'src/testing/fixtures';
import { IssueRelationSubType } from '../../constants/issue-relation-subtype.enum';
import { IssueRelationType } from '../../constants/issue-relation-type.enum';
import { ReadIssueRelationDto } from '../../model/issue-relation.model';
import { HandleSide } from './constants/gantt-handle-side.enum';
import { createGanttFixture } from './gantt-testbed.helper';

const PROJECT = 10;

function schedule(idProject = PROJECT): ReadIssueRelationDto {
    return Fixtures.relation({
        idProject,
        idIssueRelation: 77,
        relationType: IssueRelationType.Schedule,
        relationSubType: IssueRelationSubType.FinishToStart,
        from: Fixtures.relationRef({ idIssuePublic: 1 }),
        to: Fixtures.relationRef({ idIssuePublic: 2 })
    });
}

describe('IssueGanttComponent relation notices (TestBed)', () => {
    let comp: any;
    let mocks: any;

    beforeEach(async () => {
        localStorage.clear();
        const result = await createGanttFixture();
        comp = result.comp;
        mocks = result.mocks;
        mocks.ganttServiceMock.addRelations.mockClear();
        mocks.ganttServiceMock.removeRelation.mockClear();
    });

    it('adds and removes the arrow somebody else changed', () => {
        const relations = [schedule()];
        mocks.noticeServiceMock.relation$.next({ action: NoticeAction.Create, payload: relations });
        expect(mocks.ganttServiceMock.addRelations).toHaveBeenCalledExactlyOnceWith(relations);

        mocks.noticeServiceMock.relation$.next({ action: NoticeAction.Delete, payload: relations });
        expect(mocks.ganttServiceMock.removeRelation).toHaveBeenCalledExactlyOnceWith(77);
    });

    it('ignores the relations of another project', () => {
        for (const action of [NoticeAction.Create, NoticeAction.Delete]) {
            mocks.noticeServiceMock.relation$.next({ action, payload: [schedule(PROJECT + 1)] });
        }
        expect(mocks.ganttServiceMock.addRelations).not.toHaveBeenCalled();
        expect(mocks.ganttServiceMock.removeRelation).not.toHaveBeenCalled();
    });

    it('draws one arrow when the notice comes before the answer of the server', () => {
        mocks.relationApiMock.insert$.mockReturnValue(new Subject());
        comp.onRelationCreated(1, HandleSide.Right, 2, HandleSide.Left);
        expect(comp.relations()).toHaveLength(1);

        const { data$ } = mocks.ganttServiceMock;
        data$.next({ ...data$.value, relations: [schedule()] });

        expect(comp.relations().map((r: ReadIssueRelationDto) => r.idIssueRelation)).toEqual([77]);
    });
});
