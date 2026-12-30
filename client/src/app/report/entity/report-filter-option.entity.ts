export interface ReportFilterChoice {
    /** `null` is "no value". */
    value: string | number | null;
    label: string;
    color?: string;
}

export interface ReportFilterSummary {
    label: string;
    text: string;
}
