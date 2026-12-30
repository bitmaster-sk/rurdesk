import { Injectable, inject, signal } from '@angular/core';
import { Observable, of } from 'rxjs';
import { tap } from 'rxjs/operators';
import { ReportApi } from '../api/report.api.service';
import { ReportCatalog } from '../model/report.model';

/** What reports can be made of; the same for every project. */
@Injectable({ providedIn: 'root' })
export class ReportCatalogStore {
    private readonly api = inject(ReportApi);

    private readonly _catalog = signal<ReportCatalog | null>(null);
    public readonly catalog = this._catalog.asReadonly();

    public load$(): Observable<ReportCatalog> {
        const known = this._catalog();
        return known
            ? of(known)
            : this.api.loadCatalog$().pipe(tap(catalog => this._catalog.set(catalog)));
    }
}
