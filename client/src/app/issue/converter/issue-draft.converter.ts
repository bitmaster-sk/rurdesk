import { User } from '../../auth/model/user.model';
import { CreateIssueReq, Issue } from '../model/issue.model';
import { IssueConverter } from './issue.converter';

/** Makes the task the new-task form starts from. It has no ids, which is how the form tells it
 *  from a saved one. */
export abstract class IssueDraftConverter {
    public static toEmpty(idProject: number): CreateIssueReq {
        return {
            idProject,
            idState: null,
            idSeverity: null,
            idIssueType: null,
            title: '',
            description: '',
            tracked: 0
        };
    }

    public static toClone(source: Issue, title: string, members: User[]): CreateIssueReq {
        return {
            idProject: source.idProject,
            idState: source.idState,
            idSeverity: source.idSeverity,
            idIssueType: source.idIssueType,
            title,
            description: source.description,
            assignedTo: IssueConverter.toCloneAssignee(source.assignedTo, members),
            estimated: source.estimated,
            points: source.points,
            scheduledAt: source.scheduledAt,
            tracked: 0
        };
    }
}
