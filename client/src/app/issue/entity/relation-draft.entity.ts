import { IssueRelationSubType } from '../constants/issue-relation-subtype.enum';
import { RelationKind } from '../constants/relation-kind.enum';

/** A relation as it is being filled in. */
export interface RelationDraft {
    kind: RelationKind;
    subType: IssueRelationSubType;
    lagText: string;
}
