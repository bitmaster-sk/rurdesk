import {
    Report,
    ReportBucket,
    ReportCatalog,
    ReportCatalogControl,
    ReportCatalogMeasure,
    ReportCatalogWhere,
    ReportControl,
    ReportDefinition,
    ReportOp,
    ReportOptions,
    ReportQueryRes,
    ReportResult
} from 'src/app/report/model/report.model';

const DEFINITION: ReportDefinition = {
    v: 1,
    filters: [
        {
            id: 'period',
            control: 'dateRange',
            targets: { issue: 'createdAt' },
            default: { within: '30d' }
        },
        { id: 'people', control: 'users', targets: { issue: 'assignee' } }
    ],
    blocks: [
        {
            id: 'open',
            type: 'number',
            title: 'Open tasks',
            w: 4,
            query: { entity: 'issue', measure: { op: 'count' } }
        },
        {
            id: 'new',
            type: 'number',
            title: 'New tasks',
            w: 8,
            query: { entity: 'issue', measure: { op: 'count' } }
        }
    ]
};

const BUCKETS: ReportBucket[] = ['day', 'week', 'month'];
const names = (key: string): ReportCatalogWhere => ({ key, kind: 'names', isNullable: true });
const period = (key: string): ReportCatalogWhere => ({ key, kind: 'period', isNullable: false });
const DURATION_OPS: ReportOp[] = ['avg', 'median', 'p85'];
const durations = (field: string): ReportCatalogMeasure[] =>
    DURATION_OPS.map(op => ({ op, field, unit: 'seconds' }));
const TASK_WHERE: ReportCatalogWhere[] = [
    { key: 'projects', kind: 'projects', isNullable: false },
    names('states'),
    names('severities'),
    names('issueTypes'),
    names('tags'),
    names('sprints'),
    { key: 'assignees', kind: 'users', isNullable: true },
    { key: 'authors', kind: 'users', isNullable: false }
];
const FLAG: ReportCatalogWhere = { key: 'isOpen', kind: 'flag', isNullable: false };
const PERIODS = [period('createdAt'), period('updatedAt'), period('closedAt')];
const namesControl = (name: ReportControl, field: string): ReportCatalogControl => ({
    name,
    kind: 'names',
    targets: { issue: [field], track: [field] }
});

/** The same as the answer of the server. */
const CATALOG: ReportCatalog = {
    version: 1,
    entities: [
        {
            name: 'issue',
            fields: [
                { name: 'project' },
                { name: 'state' },
                { name: 'severity' },
                { name: 'issueType' },
                { name: 'assignee' },
                { name: 'author' },
                { name: 'tag' },
                { name: 'sprint' },
                { name: 'isOpen' },
                { name: 'createdAt', buckets: BUCKETS },
                { name: 'updatedAt', buckets: BUCKETS },
                { name: 'closedAt', buckets: BUCKETS }
            ],
            measures: [
                { op: 'count' },
                { op: 'sum', field: 'estimated', unit: 'seconds' },
                { op: 'avg', field: 'estimated', unit: 'seconds' },
                { op: 'sum', field: 'tracked', unit: 'seconds' },
                { op: 'avg', field: 'tracked', unit: 'seconds' },
                { op: 'sum', field: 'points', unit: 'points' },
                { op: 'avg', field: 'points', unit: 'points' },
                ...durations('leadTime'),
                ...durations('cycleTime')
            ],
            where: [...TASK_WHERE, FLAG, ...PERIODS]
        },
        {
            name: 'track',
            fields: [
                { name: 'project' },
                { name: 'user' },
                { name: 'issue' },
                { name: 'startAt', buckets: BUCKETS }
            ],
            measures: [
                { op: 'count' },
                { op: 'sum', field: 'tracked', unit: 'seconds' },
                { op: 'avg', field: 'tracked', unit: 'seconds' }
            ],
            where: [
                ...TASK_WHERE,
                { key: 'users', kind: 'users', isNullable: false },
                FLAG,
                ...PERIODS,
                period('startAt')
            ]
        }
    ],
    blocks: [
        { type: 'number', hasQuery: true, minGroups: 0, maxGroups: 0 },
        { type: 'pie', hasQuery: true, minGroups: 1, maxGroups: 1 },
        { type: 'bar', hasQuery: true, minGroups: 1, maxGroups: 2 },
        { type: 'line', hasQuery: true, minGroups: 1, maxGroups: 2 },
        { type: 'table', hasQuery: true, minGroups: 1, maxGroups: 2 },
        { type: 'text', hasQuery: false, minGroups: 0, maxGroups: 0 }
    ],
    controls: [
        {
            name: 'dateRange',
            kind: 'period',
            targets: {
                issue: ['createdAt', 'updatedAt', 'closedAt'],
                track: ['createdAt', 'updatedAt', 'closedAt', 'startAt']
            }
        },
        {
            name: 'users',
            kind: 'users',
            targets: { issue: ['assignee', 'author'], track: ['assignee', 'author', 'user'] }
        },
        namesControl('states', 'state'),
        namesControl('severities', 'severity'),
        namesControl('issueTypes', 'issueType'),
        namesControl('tags', 'tag'),
        {
            name: 'projects',
            kind: 'projects',
            targets: { issue: ['project'], track: ['project'] }
        }
    ],
    orders: ['value', 'label'],
    widths: [3, 4, 6, 8, 12],
    limits: {
        filters: 8,
        blocks: 24,
        groups: 100,
        defaultGroups: 20,
        series: 12,
        buckets: 400,
        values: 100,
        textLength: 500,
        definitionBytes: 32768
    }
};

export abstract class ReportFixture {
    public static readonly catalog = CATALOG;

    public static report(over: Partial<Report> = {}): Report {
        return {
            idReport: 5,
            idProject: 3,
            name: 'Weekly',
            description: 'For the team',
            isShared: false,
            createBy: 1,
            createByName: 'Jana',
            updateAt: '2026-12-28T10:00:00Z',
            definition: DEFINITION,
            ...over
        };
    }

    public static readonly options: ReportOptions = {
        users: [
            { idUser: 1, name: 'Jana' },
            { idUser: 2, name: 'Peter' }
        ]
    };

    public static number(id: string, value: number): ReportResult {
        return {
            id,
            status: 'ok',
            warnings: [],
            columns: [{ kind: 'measure', op: 'count' }],
            rows: [{ keys: [], value }],
            hasOther: false,
            isTruncated: false
        };
    }

    public static answer(open = 4, created = 7): ReportQueryRes {
        return {
            results: [ReportFixture.number('open', open), ReportFixture.number('new', created)]
        };
    }
}
