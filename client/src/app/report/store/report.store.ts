import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Observable, Subject, defer, forkJoin, of, throwError } from 'rxjs';
import { catchError, finalize, map, switchMap, takeUntil, tap } from 'rxjs/operators';
import { RequestContext } from 'src/app/core/request-context';
import { SprintApi } from 'src/app/issue/api/sprint.api.service';
import { ApiError } from 'src/app/shared/model/api-error.model';
import { ReportApi } from '../api/report.api.service';
import { ReportDefinitionConverter } from '../converter/report-definition.converter';
import { ReportFilterConverter } from '../converter/report-filter.converter';
import {
    Report,
    ReportDefinition,
    ReportFilterValue,
    ReportFilterValues,
    ReportOptionControl,
    ReportOptions,
    ReportResult
} from '../model/report.model';
import { ReportCatalogStore } from './report-catalog.store';

const MAX_SAVE_RETRIES = 2;
/** The controls every condition takes its values from. */
const EDIT_CONTROLS: ReportOptionControl[] = [
    'users',
    'states',
    'severities',
    'issueTypes',
    'tags'
];

/** `conflict`: somebody else changed the content; `gone`: there is nothing to save to. */
export type ReportSaveOutcome = 'saved' | 'conflict' | 'gone';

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
    private readonly sprintApi = inject(SprintApi);
    private readonly catalogStore = inject(ReportCatalogStore);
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

    private readonly _draft = signal<ReportDefinition | null>(null);
    private readonly _isStartingEdit = signal(false);
    private readonly _hasEditFailed = signal(false);
    private readonly _isSaving = signal(false);
    private readonly _isLocked = signal(false);
    /** The content the last draft replaced. */
    private readonly undoable = signal<ReportDefinition | null>(null);

    /** The report as it is saved. */
    public readonly report = this._report.asReadonly();
    public readonly catalog = this.catalogStore.catalog;
    /** What the page shows: the edited content, otherwise the saved one. */
    public readonly definition = computed(
        () => this._draft() ?? this._report()?.definition ?? null
    );
    public readonly isEditing = computed(() => this._draft() !== null);
    public readonly isStartingEdit = this._isStartingEdit.asReadonly();
    public readonly hasEditFailed = this._hasEditFailed.asReadonly();
    public readonly isSaving = this._isSaving.asReadonly();
    /** An agent works on the content: it cannot be changed, saved nor cancelled; filters can. */
    public readonly isLocked = this._isLocked.asReadonly();
    public readonly canUndo = computed(() => this.undoable() !== null);
    /** The edited content differs from the saved one. */
    public readonly isChanged = computed(() => {
        const draft = this._draft();
        const report = this._report();
        return !!draft && !!report && !ReportDefinitionConverter.isSame(draft, report.definition);
    });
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
    /** `false` only cancels the running request. */
    private readonly query$ = new Subject<boolean>();
    private readonly options$ = new Subject<boolean>();
    private readonly editStart$ = new Subject<boolean>();
    private isPaused = false;
    private isQueryPending = false;
    /** The newer report a save ran into. */
    private latest: Report | null = null;
    /** The last save found no report. */
    private isGone = false;
    /** The content the edit opens with instead of the saved one, kept until the catalog loads. */
    private wanted: { definition: ReportDefinition; isUndoable: boolean } | null = null;

    public constructor() {
        this.query$
            .pipe(
                switchMap(isWanted => (isWanted ? this.runQuery$() : EMPTY)),
                takeUntilDestroyed()
            )
            .subscribe();
        this.options$
            .pipe(
                switchMap(isWanted => (isWanted ? this.runOptions$() : EMPTY)),
                takeUntilDestroyed()
            )
            .subscribe();
        this.editStart$
            .pipe(
                switchMap(isWanted => (isWanted ? this.runEditStart$() : EMPTY)),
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
        this.query$.next(false);
        this.options$.next(false);
        this.editStart$.next(false);
        this.isPaused = false;
        this.isQueryPending = false;
        this.latest = null;
        this.isGone = false;
        this.wanted = null;
        this._isLocked.set(false);
        this.undoable.set(null);
        this._draft.set(null);
        this._isStartingEdit.set(false);
        this._hasEditFailed.set(false);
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
        if (this._report()) {
            this.requestQuery();
        } else if (this.address) {
            const { idProject, idReport, filters } = this.address;
            this.load(idProject, idReport, filters);
        }
    }

    public loadOptions(): void {
        this.options$.next(this._report() !== null);
    }

    public setFilter(id: string, value: ReportFilterValue | null): void {
        const isEmpty = Array.isArray(value) && value.length === 0;
        this.choose({ ...this._chosen(), [id]: isEmpty ? null : value });
    }

    public resetFilters(): void {
        this.choose({});
    }

    /** Opens the content of the report for changes once it is known what they can be. */
    public startEdit(): void {
        if (this._report() && !this.isEditing()) {
            this.editStart$.next(true);
        }
    }

    /** Takes over a change of the edited content; without `Save` it stays on the page only. */
    public edit(definition: ReportDefinition): void {
        const previous = this._draft();
        const catalog = this.catalog();
        if (!previous || !catalog || this._isSaving() || this._isLocked()) {
            return;
        }
        this.undoable.set(null);
        this._draft.set(ReportDefinitionConverter.toValid(definition, catalog));
        this.onReplaced(previous);
    }

    /** Replaces the edited content, also while it is locked; opens the edit when it is closed. */
    public takeContent(definition: ReportDefinition, isUndoable: boolean): void {
        const previous = this._draft();
        const catalog = this.catalog();
        if (!previous || !catalog) {
            this.wanted = { definition, isUndoable };
            this.startEdit();
            return;
        }
        this._draft.set(ReportDefinitionConverter.toValid(definition, catalog));
        this.undoable.set(isUndoable ? previous : null);
        this.onReplaced(previous);
    }

    /** Returns to the content before the last draft. */
    public undoDraft(): void {
        const content = this.undoable();
        if (content) {
            this.edit(content);
        }
    }

    public setLocked(isLocked: boolean): void {
        this._isLocked.set(isLocked);
        if (isLocked) {
            this.undoable.set(null);
        }
    }

    /** Returns to the saved content, the newer one when a save ran into it. */
    public cancelEdit(): void {
        const previous = this._draft();
        if (!previous || this._isSaving() || this._isLocked()) {
            return;
        }
        this.undoable.set(null);
        this._draft.set(null);
        if (this.isGone) {
            this.query$.next(false);
            this._report.set(null);
            this._isMissing.set(true);
            return;
        }
        if (this.latest) {
            this._report.set(this.latest);
            this.latest = null;
            this.options$.next(true);
        }
        this.onReplaced(previous);
    }

    /** Drops the edit of a page that is about to close. */
    public discardEdit(): void {
        this.query$.next(false);
        this._draft.set(null);
    }

    /** Leaves the server to another request; what the page asks for meanwhile waits. */
    public pauseQuery(): void {
        this.isPaused = true;
        if (this._isLoading()) {
            this.isQueryPending = true;
            this.query$.next(false);
        }
    }

    public resumeQuery(): void {
        this.isPaused = false;
        if (this.isQueryPending) {
            this.requestQuery();
        }
    }

    /** Saves the edited content and ends the edit. Opening another report ends the save. */
    public saveEdit$(): Observable<ReportSaveOutcome> {
        return this.runSave$(this._report());
    }

    /** Saves over the newer report the last save ran into. */
    public overwrite$(): Observable<ReportSaveOutcome> {
        return this.runSave$(this.latest);
    }

    /** Takes over the saved report, whose definition somebody else may have changed. */
    public setReport(report: Report): void {
        const definition = JSON.stringify(this._report()?.definition);
        this.adopt(report);
        if (JSON.stringify(report.definition) !== definition) {
            this.options$.next(true);
            this.requestQuery();
        }
    }

    /** Makes the chosen filters the defaults of the saved report. Opening another report ends it. */
    public saveFilters$(): Observable<Report> {
        return this.trySave$(MAX_SAVE_RETRIES).pipe(
            takeUntil(this.address$),
            takeUntilDestroyed(this.destroyRef)
        );
    }

    private runSave$(target: Report | null): Observable<ReportSaveOutcome> {
        const draft = this._draft();
        if (!target || !draft || this._isSaving() || this._isLocked()) {
            return EMPTY;
        }
        return defer(() => {
            this._isSaving.set(true);
            return this.trySaveEdit$(target, draft, MAX_SAVE_RETRIES);
        }).pipe(
            takeUntil(this.address$),
            takeUntilDestroyed(this.destroyRef),
            finalize(() => this._isSaving.set(false))
        );
    }

    private trySaveEdit$(
        target: Report,
        draft: ReportDefinition,
        retries: number
    ): Observable<ReportSaveOutcome> {
        return this.api.updateDefinition$(target, draft).pipe(
            map((saved): ReportSaveOutcome => {
                this._report.set(saved);
                this.undoable.set(null);
                this._draft.set(null);
                this.latest = null;
                this.isGone = false;
                this.onReplaced(draft);
                return 'saved';
            }),
            catchError((error: HttpErrorResponse) =>
                ApiError.bodyOf(error)?.code === 'REPORT_CHANGED'
                    ? this.resolveConflict$(target, draft, retries)
                    : throwError(() => error)
            ),
            catchError((error: HttpErrorResponse) => {
                if (error.status !== 404) {
                    return throwError(() => error);
                }
                this.isGone = true;
                return of('gone' as const);
            })
        );
    }

    /** Saves again over a newer report whose content is still the one the edit began with. */
    private resolveConflict$(
        { idReport }: Report,
        draft: ReportDefinition,
        retries: number
    ): Observable<ReportSaveOutcome> {
        return this.api.loadOne$(idReport).pipe(
            switchMap(latest => {
                const base = this._report()?.definition;
                const isUntouched =
                    !!base && ReportDefinitionConverter.isSame(latest.definition, base);
                if (isUntouched && retries > 0) {
                    return this.trySaveEdit$(latest, draft, retries - 1);
                }
                this.latest = latest;
                this.isGone = false;
                return of('conflict' as const);
            })
        );
    }

    /** Keeps the choices, the results and the request that still fit the shown content. */
    private onReplaced(previous: ReportDefinition): void {
        const next = this.definition();
        if (!next) {
            return;
        }
        const chosen = ReportDefinitionConverter.toValidValues(next, this._chosen());
        this._chosen.set(ReportFilterConverter.toChosen(next, chosen));
        this._data.update(
            data =>
                data && {
                    ...data,
                    results: ReportDefinitionConverter.keepResults(data.results, previous, next)
                }
        );
        const hasFailed = !this.isEditing() && this._queryError() !== null;
        if (hasFailed || !ReportDefinitionConverter.isSameData(previous, next)) {
            this.requestQuery();
        }
    }

    private requestQuery(): void {
        this.isQueryPending = this.isPaused;
        if (!this.isPaused) {
            this.query$.next(true);
        }
    }

    private runEditStart$(): Observable<unknown> {
        this._isStartingEdit.set(true);
        this._hasEditFailed.set(false);
        return this.catalogStore.load$().pipe(
            tap(() => {
                this._isStartingEdit.set(false);
                this._draft.set(this._report()?.definition ?? null);
                this.options$.next(true);
                if (this.wanted) {
                    const { definition, isUndoable } = this.wanted;
                    this.wanted = null;
                    this.takeContent(definition, isUndoable);
                }
            }),
            catchError(() => {
                this._isStartingEdit.set(false);
                this._hasEditFailed.set(true);
                return EMPTY;
            })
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
                this.options$.next(true);
                this.requestQuery();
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
        const definition = this.definition();
        if (!definition) {
            return;
        }
        this._chosen.set(ReportFilterConverter.toChosen(definition, values));
        this.requestQuery();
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
                this.options$.next(true);
                this.requestQuery();
            }),
            catchError((error: HttpErrorResponse) => {
                (error.status === 404 ? this._isMissing : this._hasLoadFailed).set(true);
                return EMPTY;
            })
        );
    }

    private runQuery$(): Observable<unknown> {
        const report = this._report();
        const definition = this.definition();
        if (!report || !definition) {
            return EMPTY;
        }
        this._isLoading.set(true);
        this._queryError.set(null);
        return this.api
            .query$({
                idReport: report.idReport,
                definition,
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
        if (error.status === 404 && this.isEditing()) {
            this._queryError.set({ key: 'REPORT.EDIT.GONE', isRejected: false });
            return;
        }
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

    private runOptions$(): Observable<unknown> {
        const report = this._report();
        const definition = this.definition();
        if (!report || !definition) {
            return EMPTY;
        }
        this._haveOptionsFailed.set(false);
        const isEditing = this.isEditing();
        const controls = isEditing
            ? [...EDIT_CONTROLS, ...ReportStore.projectsControl(definition)]
            : definition.filters
                  .map(filter => filter.control)
                  .filter((control): control is ReportOptionControl => control !== 'dateRange');
        const requests: Observable<ReportOptions>[] = [];
        if (controls.length > 0) {
            requests.push(this.api.loadOptions$(report.idReport, [...new Set(controls)]));
        }
        if (isEditing) {
            requests.push(this.loadSprints$(report));
        }
        if (requests.length === 0) {
            this._options.set({});
            return EMPTY;
        }
        return forkJoin(
            requests.map(request$ =>
                request$.pipe(
                    tap(options => this._options.update(known => ({ ...known, ...options }))),
                    catchError(() => {
                        this._haveOptionsFailed.set(true);
                        return of(null);
                    })
                )
            )
        );
    }

    private loadSprints$({ idProject }: Report): Observable<ReportOptions> {
        return this.sprintApi.loadByProject$(idProject, RequestContext.disableErrorToast()).pipe(
            map(sprints => ({
                sprints: [...new Set(sprints.map(({ name }) => name))].map(name => ({ name }))
            }))
        );
    }

    /** Projects are not offered, but a report that already uses them shows their names. */
    private static projectsControl({ filters, blocks }: ReportDefinition): ReportOptionControl[] {
        const isUsed =
            filters.some(({ control }) => control === 'projects') ||
            blocks.some(({ query }) => 'projects' in (query?.where ?? {}));
        return isUsed ? ['projects'] : [];
    }
}
