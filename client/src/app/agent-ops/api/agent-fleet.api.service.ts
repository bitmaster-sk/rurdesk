import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { AgentFleetItem } from '../model/agent-fleet.model';

@Injectable({ providedIn: 'root' })
export class AgentFleetApi {
    private readonly http = inject(HttpClient);

    public load$(): Observable<AgentFleetItem[]> {
        return this.http.get<AgentFleetItem[]>('/api/private/agent/fleet');
    }
}
