export type ReportEntity = 'issue' | 'track';

export type ReportOptionControl =
    'users' | 'states' | 'severities' | 'issueTypes' | 'tags' | 'projects';

/** Where the offered values come from; sprints have no filter. */
export type ReportOptionSource = ReportOptionControl | 'sprints';

export type ReportControl = 'dateRange' | ReportOptionControl;

export type ReportBlockType = 'number' | 'pie' | 'bar' | 'line' | 'table' | 'text';

export type ReportBucket = 'day' | 'week' | 'month';

export type ReportOrder = 'value' | 'label';

export type ReportOp = 'count' | 'sum' | 'avg' | 'median' | 'p85';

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
    order?: ReportOrder;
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
    /** Only these blocks are computed; all of them when left out. */
    blockIds?: string[];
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

/** How many of the closed tasks a block could count. */
export interface ReportCoverage {
    counted: number;
    total: number;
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
    coverage?: ReportCoverage;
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

export type ReportOptions = Partial<Record<ReportOptionSource, ReportOption[]>>;

export type ReportValueKind = 'names' | 'users' | 'projects' | 'period' | 'flag';

export interface ReportCatalogField {
    name: string;
    /** Only a time field has them. */
    buckets?: ReportBucket[];
}

export interface ReportCatalogMeasure {
    op: ReportOp;
    field?: string;
    unit?: string;
}

export interface ReportCatalogWhere {
    key: string;
    kind: ReportValueKind;
    isNullable: boolean;
}

export interface ReportCatalogEntity {
    name: ReportEntity;
    fields: ReportCatalogField[];
    measures: ReportCatalogMeasure[];
    where: ReportCatalogWhere[];
}

export interface ReportCatalogBlock {
    type: ReportBlockType;
    hasQuery: boolean;
    minGroups: number;
    maxGroups: number;
}

export interface ReportCatalogControl {
    name: ReportControl;
    kind: ReportValueKind;
    targets: Record<ReportEntity, string[]>;
}

export interface ReportCatalogLimits {
    filters: number;
    blocks: number;
    groups: number;
    defaultGroups: number;
    series: number;
    buckets: number;
    values: number;
    textLength: number;
    definitionBytes: number;
}

/** What a report can be made of. */
export interface ReportCatalog {
    version: number;
    entities: ReportCatalogEntity[];
    blocks: ReportCatalogBlock[];
    controls: ReportCatalogControl[];
    orders: ReportOrder[];
    widths: number[];
    limits: ReportCatalogLimits;
}
