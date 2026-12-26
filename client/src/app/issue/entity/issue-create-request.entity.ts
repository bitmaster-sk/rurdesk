import { RelationKind } from '../constants/relation-kind.enum';
import { Issue } from '../model/issue.model';

/** The open task a new task is linked to. */
export interface IssueCreateRelation {
    issue: Issue;
    kind: RelationKind;
    hasParent: boolean;
    /** Goes back to choosing an existing task. */
    chooseExisting: (kind: RelationKind) => void;
}

/** What the new-task dialog is asked to open with. */
export interface IssueCreateRequest {
    idProject: number;
    cloneSource?: Issue;
    relation?: IssueCreateRelation;
}
