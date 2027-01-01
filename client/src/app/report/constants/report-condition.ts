import { ReportOptionSource } from '../model/report.model';

export interface ReportCondition {
    /** The field whose name the condition carries. */
    field: string;
    /** Where the offered values come from; a period and a flag have none. */
    source?: ReportOptionSource;
}

/** The conditions the editor understands, by their key. */
export const REPORT_CONDITION: Partial<Record<string, ReportCondition>> = {
    projects: { field: 'project', source: 'projects' },
    states: { field: 'state', source: 'states' },
    severities: { field: 'severity', source: 'severities' },
    issueTypes: { field: 'issueType', source: 'issueTypes' },
    tags: { field: 'tag', source: 'tags' },
    sprints: { field: 'sprint', source: 'sprints' },
    assignees: { field: 'assignee', source: 'users' },
    authors: { field: 'author', source: 'users' },
    users: { field: 'user', source: 'users' },
    isOpen: { field: 'isOpen' },
    createdAt: { field: 'createdAt' },
    updatedAt: { field: 'updatedAt' },
    closedAt: { field: 'closedAt' },
    startAt: { field: 'startAt' }
};
