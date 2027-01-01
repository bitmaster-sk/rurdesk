import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { RunFilter } from '../entity/run-filter.entity';
import { AgentRunListPage } from '../model/agent-run-list.model';

@Injectable({ providedIn: 'root' })
export class AgentRunListApi {
    private readonly http = inject(HttpClient);

    /** Loads the first page without a cursor. */
    public loadPage$(filter: RunFilter, cursor: string | null): Observable<AgentRunListPage> {
        let params = new HttpParams();
        for (const [name, value] of Object.entries({ ...filter, cursor })) {
            if (value !== null) {
                params = params.set(name, value);
            }
        }
        return this.http.get<AgentRunListPage>('/api/private/agent/runs', { params });
    }
}
