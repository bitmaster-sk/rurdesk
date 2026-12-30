import { ReportBlock, ReportDefinition, ReportQuery } from '../model/report.model';

const VERSION = 1;

const OPEN_TASKS: ReportQuery = {
    entity: 'issue',
    measure: { op: 'count' },
    where: { isOpen: true }
};
const NEW_TASKS: ReportQuery = { entity: 'issue', measure: { op: 'count' } };
const TRACKED_TIME: ReportQuery = { entity: 'track', measure: { op: 'sum', field: 'tracked' } };
const ANY_PERIOD: ReportBlock['filters'] = { period: null };

export abstract class ReportStarterConverter {
    public static toEmpty(): ReportDefinition {
        return { v: VERSION, filters: [], blocks: [] };
    }

    /** Common numbers and charts to start a report with. */
    public static toDefinition(translate: (key: string) => string): ReportDefinition {
        const title = (key: string): string => translate(`REPORT.STARTER.${key}`);
        return {
            v: VERSION,
            filters: [
                {
                    id: 'period',
                    control: 'dateRange',
                    targets: { issue: 'createdAt', track: 'startAt' },
                    default: { within: '30d' }
                },
                {
                    id: 'people',
                    control: 'users',
                    targets: { issue: 'assignee', track: 'user' }
                }
            ],
            blocks: [
                {
                    id: 'open',
                    type: 'number',
                    title: title('OPEN'),
                    w: 4,
                    filters: ANY_PERIOD,
                    query: OPEN_TASKS
                },
                {
                    id: 'tracked',
                    type: 'number',
                    title: title('TRACKED'),
                    w: 4,
                    query: TRACKED_TIME
                },
                { id: 'new', type: 'number', title: title('NEW'), w: 4, query: NEW_TASKS },
                {
                    id: 'by-status',
                    type: 'bar',
                    title: title('BY_STATUS'),
                    w: 6,
                    filters: ANY_PERIOD,
                    query: { ...OPEN_TASKS, groupBy: [{ field: 'state' }] }
                },
                {
                    id: 'by-severity',
                    type: 'pie',
                    title: title('BY_SEVERITY'),
                    w: 6,
                    filters: ANY_PERIOD,
                    query: { ...OPEN_TASKS, groupBy: [{ field: 'severity' }] }
                },
                {
                    id: 'new-by-week',
                    type: 'line',
                    title: title('NEW_BY_WEEK'),
                    w: 12,
                    query: { ...NEW_TASKS, groupBy: [{ field: 'createdAt', bucket: 'week' }] }
                },
                {
                    id: 'tracked-by-person',
                    type: 'table',
                    title: title('TRACKED_BY_PERSON'),
                    w: 12,
                    query: { ...TRACKED_TIME, groupBy: [{ field: 'user' }] }
                }
            ]
        };
    }
}
