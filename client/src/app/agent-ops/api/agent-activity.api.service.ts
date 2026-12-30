import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { AgentActivityPage } from '../model/agent-activity.model';

@Injectable({ providedIn: 'root' })
export class AgentActivityApi {
    private readonly http = inject(HttpClient);

    /** Loads the newest events without a cursor. */
    public loadPage$(
        idUserAgent: number | null,
        cursor: string | null
    ): Observable<AgentActivityPage> {
        let params = new HttpParams();
        if (idUserAgent !== null) {
            params = params.set('idUserAgent', idUserAgent);
        }
        if (cursor !== null) {
            params = params.set('cursor', cursor);
        }
        return this.http.get<AgentActivityPage>('/api/private/agent/activity', { params });
    }
}
