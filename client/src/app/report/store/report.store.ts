import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Observable, Subject, throwError } from 'rxjs';
import { catchError, switchMap, takeUntil, tap } from 'rxjs/operators';
import { ApiError } from 'src/app/shared/model/api-error.model';
import { ReportApi } from '../api/report.api.service';
import { ReportFilterConverter } from '../converter/report-filter.converter';
import {
    Report,
    ReportFilterValue,
    ReportFilterValues,
    ReportOptionControl,
    ReportOptions,
    ReportResult
} from '../model/report.model';

const MAX_SAVE_RETRIES = 2;

export interface ReportData {
    results: ReportResult[];
    loadedAt: Date;
}

export interface ReportQueryError {
    key: string;
    /** The server refused the filters; other values can help, another try cannot. */
    isRejected: boolean;
}

interface Address {
    idProject: number;
    idReport: number;
    filters: string | null;
}

/** The open report, its filters and data; one for each report page. */
@Injectable()
export class ReportStore {
    private readonly api = inject(ReportApi);
    private readonly destroyRef = inject(DestroyRef);

    private readonly _report = signal<Report | null>(null);
    private readonly _isMissing = signal(false);
    private readonly _hasLoadFailed = signal(false);
    private readonly _chosen = signal<ReportFilterValues>({});
    private readonly _data = signal<ReportData | null>(null);
    private readonly _isLoading = signal(false);
    private readonly _queryError = signal<ReportQueryError | null>(null);
    private readonly _options = signal<ReportOptions | null>(null);
    private readonly _haveOptionsFailed = signal(false);

    public readonly report = this._report.asReadonly();
    /** The report does not exist, or the user may not see it. */
    public readonly isMissing = this._isMissing.asReadonly();
    public readonly hasLoadFailed = this._hasLoadFailed.asReadonly();
    /** The filter values that differ from the defaults of the report. */
    public readonly chosen = this._chosen.asReadonly();
    public readonly data = this._data.asReadonly();
    public readonly isLoading = this._isLoading.asReadonly();
    public readonly queryError = this._queryError.asReadonly();
    public readonly options = this._options.asReadonly();
    public readonly haveOptionsFailed = this._haveOptionsFailed.asReadonly();
    public readonly hasChosen = computed(() => Object.keys(this._chosen()).length > 0);

    private address: Address | null = null;
    private readonly address$ = new Subject<Address>();
    /** `null` only cancels the running request. */
    private readonly query$ = new Subject<Report | null>();
    private readonly options$ = new Subject<Report | null>();

    public constructor() {
        this.query$
            .pipe(
                switchMap(report => (report ? this.runQuery$(report) : EMPTY)),
                takeUntilDestroyed()
            )
            .subscribe();
        this.options$
            .pipe(
                switchMap(report => (report ? this.runOptions$(report) : EMPTY)),
                takeUntilDestroyed()
            )
            .subscribe();
        this.address$
            .pipe(
                switchMap(address => this.runLoad$(address)),
                takeUntilDestroyed()
            )
            .subscribe();
    }

    public load(idProject: number, idReport: number, filters: string | null): void {
        this.query$.next(null);
        this.options$.next(null);
        this._report.set(null);
        this._chosen.set({});
        this._data.set(null);
        this._isLoading.set(false);
        this._queryError.set(null);
        this._options.set(null);
        this._haveOptionsFailed.set(false);
        this._isMissing.set(false);
        this._hasLoadFailed.set(false);
        this.address = { idProject, idReport, filters };
        this.address$.next(this.address);
    }

    /** Repeats what failed: the report, or only its data. */
    public retry(): void {
        const report = this._report();
        if (report) {
            this.query$.next(report);
        } else if (this.address) {
            const { idProject, idReport, filters } = this.address;
            this.load(idProject, idReport, filters);
        }
    }

    public loadOptions(): void {
        this.options$.next(this._report());
    }

    public setFilter(id: string, value: ReportFilterValue | null): void {
        const isEmpty = Array.isArray(value) && value.length === 0;
        this.choose({ ...this._chosen(), [id]: isEmpty ? null : value });
    }

    public resetFilters(): void {
        this.choose({});
    }

    /** Takes over the saved report, whose definition somebody else may have changed. */
    public setReport(report: Report): void {
        const definition = JSON.stringify(this._report()?.definition);
        this.adopt(report);
        if (JSON.stringify(report.definition) !== definition) {
            this.options$.next(report);
            this.query$.next(report);
        }
    }

    /** Makes the chosen filters the defaults of the saved report. Opening another report ends it. */
    public saveFilters$(): Observable<Report> {
        return this.trySave$(MAX_SAVE_RETRIES).pipe(
            takeUntil(this.address$),
            takeUntilDestroyed(this.destroyRef)
        );
    }

    private trySave$(retries: number): Observable<Report> {
        const report = this._report();
        if (!report) {
            return EMPTY;
        }
        const definition = ReportFilterConverter.withDefaults(report.definition, this._chosen());
        return this.api.updateDefinition$(report, definition).pipe(
            tap(saved => this.adopt(saved)),
            catchError((error: HttpErrorResponse) =>
                ApiError.bodyOf(error)?.code === 'REPORT_CHANGED' && retries > 0
                    ? this.reload$(report).pipe(switchMap(() => this.trySave$(retries - 1)))
                    : throwError(() => error)
            )
        );
    }

    /** Takes over the newer report with its defaults; only the chosen filters stay. */
    private reload$({ idReport }: Report): Observable<Report> {
        return this.api.loadOne$(idReport).pipe(
            tap(report => {
                this._report.set(report);
                this._chosen.set(ReportFilterConverter.toChosen(report.definition, this._chosen()));
                this.options$.next(report);
                this.query$.next(report);
            }),
            catchError((error: HttpErrorResponse) => {
                if (error.status !== 404) {
                    return throwError(() => error);
                }
                this._report.set(null);
                this._isMissing.set(true);
                return EMPTY;
            })
        );
    }

    /** Replaces the report and keeps the current filter values over its defaults. */
    private adopt(report: Report): void {
        const current = this._report() ?? report;
        const values = ReportFilterConverter.toValues(current.definition, this._chosen());
        this._report.set(report);
        this._chosen.set(ReportFilterConverter.toChosen(report.definition, values));
    }

    private choose(values: ReportFilterValues): void {
        const report = this._report();
        if (!report) {
            return;
        }
        this._chosen.set(ReportFilterConverter.toChosen(report.definition, values));
        this.query$.next(report);
    }

    private runLoad$({ idProject, idReport, filters }: Address): Observable<unknown> {
        if (!Number.isInteger(idReport)) {
            this._isMissing.set(true);
            return EMPTY;
        }
        return this.api.loadOne$(idReport).pipe(
            tap(report => {
                if (report.idProject !== idProject) {
                    this._isMissing.set(true);
                    return;
                }
                this._report.set(report);
                this._chosen.set(ReportFilterConverter.fromParam(report.definition, filters));
                this.options$.next(report);
                this.query$.next(report);
            }),
            catchError((error: HttpErrorResponse) => {
                (error.status === 404 ? this._isMissing : this._hasLoadFailed).set(true);
                return EMPTY;
            })
        );
    }

    private runQuery$(report: Report): Observable<unknown> {
        this._isLoading.set(true);
        this._queryError.set(null);
        return this.api
            .query$({
                idReport: report.idReport,
                definition: report.definition,
                filterValues: this._chosen(),
                tz: Intl.DateTimeFormat().resolvedOptions().timeZone
            })
            .pipe(
                tap(({ results }) => {
                    this._data.set({ results, loadedAt: new Date() });
                    this._isLoading.set(false);
                }),
                catchError((error: HttpErrorResponse) => {
                    this._isLoading.set(false);
                    this.onQueryFailed(error);
                    return EMPTY;
                })
            );
    }

    private onQueryFailed(error: HttpErrorResponse): void {
        if (error.status === 404) {
            this._report.set(null);
            this._isMissing.set(true);
            return;
        }
        const isInvalid = ApiError.bodyOf(error)?.code === 'REPORT_DEFINITION_INVALID';
        this._queryError.set({
            key: ApiError.translateKeyOf(error) ?? 'REPORT.LOAD_FAILED',
            isRejected: isInvalid && this.hasChosen()
        });
    }

    private runOptions$({ idReport, definition }: Report): Observable<unknown> {
        this._haveOptionsFailed.set(false);
        const controls = definition.filters
            .map(filter => filter.control)
            .filter((control): control is ReportOptionControl => control !== 'dateRange');
        if (controls.length === 0) {
            this._options.set({});
            return EMPTY;
        }
        return this.api.loadOptions$(idReport, [...new Set(controls)]).pipe(
            tap(options => this._options.set(options)),
            catchError(() => {
                this._haveOptionsFailed.set(true);
                return EMPTY;
            })
        );
    }
}
