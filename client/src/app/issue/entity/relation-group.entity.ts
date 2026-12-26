import { User } from 'src/app/auth/model/user.model';
import { IssueState } from 'src/app/state/model/issue-state.model';
import { RelationKind } from '../constants/relation-kind.enum';
import { IssueRelationRef, ReadIssueRelationDto } from '../model/issue-relation.model';

export interface RelationRow {
    relation: ReadIssueRelationDto;
    ref: IssueRelationRef;
    state: IssueState | undefined;
    assigned: User | undefined;
    /** Translation key of the schedule link, such as finish → start. */
    linkKey: string | null;
    lag: string | null;
}

export interface RelationGroup {
    kind: RelationKind;
    rows: RelationRow[];
}
