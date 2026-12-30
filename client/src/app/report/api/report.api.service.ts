import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { RequestContext } from 'src/app/core/request-context';
import {
    CreateReportReq,
    Report,
    ReportCatalog,
    ReportDefinition,
    ReportOptionControl,
    ReportOptions,
    ReportQueryReq,
    ReportQueryRes,
    ReportSummary,
    UpdateReportReq
} from '../model/report.model';

const URL = '/api/private/report';

/** The page reports the failures of the read calls and of saving the definition itself. */
@Injectable({ providedIn: 'root' })
export class ReportApi {
    private readonly http = inject(HttpClient);

    public load$(idProject: number): Observable<ReportSummary[]> {
        return this.http.get<ReportSummary[]>(URL, {
            params: { idProject },
            context: RequestContext.disableErrorToast()
        });
    }

    public loadOne$(idReport: number): Observable<Report> {
        return this.http.get<Report>(`${URL}/${idReport}`, {
            context: RequestContext.disableErrorToast()
        });
    }

    public loadCatalog$(): Observable<ReportCatalog> {
        return this.http.get<ReportCatalog>(`${URL}/catalog`, {
            context: RequestContext.disableErrorToast()
        });
    }

    public insert$(body: CreateReportReq): Observable<Report> {
        return this.http.post<Report>(URL, body);
    }

    public update$(idReport: number, body: UpdateReportReq): Observable<Report> {
        return this.http.patch<Report>(`${URL}/${idReport}`, body);
    }

    /** Fails with `REPORT_CHANGED` when the saved report is newer than the given one. */
    public updateDefinition$(
        { idReport, updateAt }: Report,
        definition: ReportDefinition
    ): Observable<Report> {
        return this.http.patch<Report>(
            `${URL}/${idReport}`,
            { definition, updateAt },
            { context: RequestContext.disableErrorToast() }
        );
    }

    public delete$(idReport: number): Observable<void> {
        return this.http.delete<void>(`${URL}/${idReport}`);
    }

    public query$(body: ReportQueryReq): Observable<ReportQueryRes> {
        return this.http.post<ReportQueryRes>(`${URL}/query`, body, {
            context: RequestContext.disableErrorToast()
        });
    }

    public loadOptions$(
        idReport: number,
        controls: ReportOptionControl[]
    ): Observable<ReportOptions> {
        return this.http.post<ReportOptions>(
            `${URL}/filter-options`,
            { idReport, controls },
            { context: RequestContext.disableErrorToast() }
        );
    }
}
