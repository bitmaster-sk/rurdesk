import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { finalize } from 'rxjs/operators';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { ReportApi } from '../api/report.api.service';
import { ReportStarterConverter } from '../converter/report-starter.converter';

@Injectable({ providedIn: 'root' })
export class ReportCreateService {
    private readonly api = inject(ReportApi);
    private readonly router = inject(Router);
    private readonly i18n = inject(I18nService);

    private readonly _isBusy = signal(false);
    public readonly isBusy = this._isBusy.asReadonly();

    /** Saves a private report with the starting content and opens it. */
    public create(idProject: number): void {
        if (this._isBusy()) {
            return;
        }
        this._isBusy.set(true);
        this.api
            .insert$({
                idProject,
                name: this.i18n.instant('REPORT.NEW_NAME'),
                isShared: false,
                definition: ReportStarterConverter.toDefinition(key => this.i18n.instant(key))
            })
            .pipe(finalize(() => this._isBusy.set(false)))
            .subscribe({
                next: ({ idReport }) =>
                    void this.router.navigate(['/project', idProject, 'report', idReport]),
                error: () => {}
            });
    }
}
