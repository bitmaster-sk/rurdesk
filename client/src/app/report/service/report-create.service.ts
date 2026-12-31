import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { finalize } from 'rxjs/operators';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { ReportApi } from '../api/report.api.service';
import { ReportStarterConverter } from '../converter/report-starter.converter';

export type ReportContent = 'empty' | 'starter' | 'ai';

@Injectable({ providedIn: 'root' })
export class ReportCreateService {
    private readonly api = inject(ReportApi);
    private readonly router = inject(Router);
    private readonly i18n = inject(I18nService);

    private readonly _isBusy = signal(false);
    public readonly isBusy = this._isBusy.asReadonly();

    /** Saves a private report and opens it; an empty one opens to be edited, for the agent also with its panel. */
    public create(idProject: number, content: ReportContent): void {
        if (this._isBusy()) {
            return;
        }
        this._isBusy.set(true);
        const isEmpty = content !== 'starter';
        this.api
            .insert$({
                idProject,
                name: this.i18n.instant('REPORT.NEW_NAME'),
                isShared: false,
                definition: isEmpty
                    ? ReportStarterConverter.toEmpty()
                    : ReportStarterConverter.toDefinition(key => this.i18n.instant(key))
            })
            .pipe(finalize(() => this._isBusy.set(false)))
            .subscribe({
                next: ({ idReport }) =>
                    void this.router.navigate(
                        ['/project', idProject, 'report', idReport],
                        isEmpty
                            ? {
                                  queryParams: {
                                      edit: true,
                                      ...(content === 'ai' && { ai: true })
                                  }
                              }
                            : {}
                    ),
                error: () => {}
            });
    }
}
