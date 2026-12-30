import {
    Report,
    ReportDefinition,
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

export abstract class ReportFixture {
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
