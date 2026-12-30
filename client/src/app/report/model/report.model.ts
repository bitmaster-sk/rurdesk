export type ReportEntity = 'issue' | 'track';

export type ReportOptionControl =
    'users' | 'states' | 'severities' | 'issueTypes' | 'tags' | 'projects';

export type ReportControl = 'dateRange' | ReportOptionControl;

export type ReportBlockType = 'number' | 'pie' | 'bar' | 'line' | 'table' | 'text';

export type ReportBucket = 'day' | 'week' | 'month';

export type ReportOp = 'count' | 'sum' | 'avg';

/** Local days as `YYYY-MM-DD`, or a rolling window such as `30d`. */
export interface ReportPeriod {
    from?: string;
    to?: string;
    within?: string;
}

/** `null` in the list means "no value". */
export type ReportValues = (string | number | null)[];

export type ReportFilterValue = ReportPeriod | ReportValues;

/** Values by filter id; `null` lifts the filter. */
export type ReportFilterValues = Record<string, ReportFilterValue | null>;

export interface ReportFilter {
    id: string;
    control: ReportControl;
    targets: Partial<Record<ReportEntity, string>>;
    default?: ReportFilterValue | null;
}

export interface ReportGroup {
    field: string;
    bucket?: ReportBucket;
}

export interface ReportQuery {
    entity: ReportEntity;
    measure: { op: ReportOp; field?: string };
    groupBy?: ReportGroup[];
    where?: Record<string, unknown>;
    limit?: number;
    order?: 'value' | 'label';
}

export interface ReportBlock {
    id: string;
    type: ReportBlockType;
    title?: string;
    w: number;
    text?: string;
    /** Another target field by filter id; `null` switches the filter off for the block. */
    filters?: Record<string, string | null>;
    query?: ReportQuery;
}

export interface ReportDefinition {
    v: number;
    filters: ReportFilter[];
    blocks: ReportBlock[];
}

export interface ReportSummary {
    idReport: number;
    idProject: number;
    name: string;
    description: string;
    isShared: boolean;
    createBy: number;
    createByName: string;
    updateAt: string;
}

export interface Report extends ReportSummary {
    definition: ReportDefinition;
}

export interface CreateReportReq {
    idProject: number;
    name: string;
    description?: string;
    isShared?: boolean;
    definition: ReportDefinition;
}

export type UpdateReportReq = Partial<Pick<Report, 'name' | 'description' | 'isShared'>>;

export interface ReportQueryReq {
    idReport: number;
    definition: ReportDefinition;
    filterValues: ReportFilterValues;
    tz: string;
}

export interface ReportColumn {
    kind: string;
    field?: string;
    bucket?: ReportBucket;
    op?: ReportOp;
}

export interface ReportKey {
    label: string;
    ids: number[];
    isNull?: boolean;
    isOther?: boolean;
    color?: string;
    from?: string;
    to?: string;
    idProject?: number;
    idIssuePublic?: number;
}

export interface ReportRow {
    keys: ReportKey[];
    value: number | null;
}

export interface ReportWarning {
    code: string;
    values: string[];
}

export interface ReportResult {
    id: string;
    status: 'ok' | 'error';
    error?: { code: string; message: string };
    warnings: ReportWarning[];
    columns: ReportColumn[];
    rows: ReportRow[];
    hasOther: boolean;
    isTruncated: boolean;
}

export interface ReportQueryRes {
    results: ReportResult[];
}

export interface ReportOption {
    name: string;
    idUser?: number;
    idProject?: number;
    color?: string;
}

export type ReportOptions = Partial<Record<ReportOptionControl, ReportOption[]>>;
