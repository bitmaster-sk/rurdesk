import { Issue } from '../model/issue.model';
import { RemainingWorkDto } from '../model/issue-relation.model';

const TITLE_LIMIT = 100;

export abstract class RemainingWorkConverter {
    /** The subtask that keeps the estimate of a task turning into a summary. */
    public static toDto(parentTitle: string, suffix: string): RemainingWorkDto {
        return {
            title: `${parentTitle} – ${suffix}`.slice(0, TITLE_LIMIT),
            description: suffix
        };
    }

    /** Only a scheduled subtask turns its parent into a summary, which then loses its own estimate. */
    public static isAsked(
        parent: Pick<Issue, 'isSummary' | 'estimated'>,
        child: Pick<Issue, 'scheduledAt'>
    ): boolean {
        return !parent.isSummary && (parent.estimated ?? 0) > 0 && !!child.scheduledAt;
    }
}
