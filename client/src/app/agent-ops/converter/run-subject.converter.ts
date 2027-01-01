import { RunSubject } from '../entity/run-subject.entity';

export abstract class RunSubjectConverter {
    public static toTitle(run: RunSubject): string {
        return run.issueTitle ?? run.releaseName ?? run.reportName ?? run.conversationTitle ?? '';
    }

    /** Null for a run that has no page to open. */
    public static toLink(run: RunSubject): string | null {
        if (run.idIssuePublic !== null) {
            return `/project/${run.idProject}/issue/${run.idIssuePublic}`;
        }
        if (run.idReport) {
            return `/project/${run.idProject}/report/${run.idReport}`;
        }
        if (run.idConversation) {
            return `/agent-chat/${run.idConversation}`;
        }
        return run.idRelease === null ? null : `/project/${run.idProject}/release/${run.idRelease}`;
    }
}
