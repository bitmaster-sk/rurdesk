import { IssueRelationSubType } from '../constants/issue-relation-subtype.enum';
import { RelationKind } from '../constants/relation-kind.enum';
import { RemainingWorkDto } from '../model/issue-relation.model';

/** How the other task is linked to the open one. */
export interface RelationLinkOptions {
    kind: RelationKind;
    /** Only for a schedule relation, like the lag. */
    subType?: IssueRelationSubType;
    lagMinutes?: number | null;
}

export interface RelationLink extends RelationLinkOptions {
    idProject: number;
    idOpen: number;
    idOther: number;
    remainingWork?: RemainingWorkDto;
}
