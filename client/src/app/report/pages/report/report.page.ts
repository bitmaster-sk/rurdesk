import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize } from 'rxjs/operators';
import { ToastNotificationService } from 'src/app/core/toast-notification.service';
import { ChartPalette } from 'src/app/shared/components/chart/chart-palette';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { ApiError } from 'src/app/shared/model/api-error.model';
import { ReportFilterChange } from '../../components/report-filter-bar/report-filter-bar.component';
import { ReportFilterConverter } from '../../converter/report-filter.converter';
import { ReportViewContext, ReportViewConverter } from '../../converter/report-view.converter';
import { Report } from '../../model/report.model';
import { ReportStore } from '../../store/report.store';

@Component({
    selector: 'app-report',
    templateUrl: './report.page.html',
    styleUrl: './report.page.scss',
    host: { class: 'block h-full overflow-y-auto' },
    providers: [ReportStore],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReportPage {
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly i18n = inject(I18nService);
    private readonly toast = inject(ToastNotificationService);
    protected readonly store = inject(ReportStore);

    protected readonly idProject = signal(0);
    protected readonly isSavingFilters = signal(false);

    private readonly context: ReportViewContext = {
        colors: ChartPalette.read(),
        translate: (key, params) => this.i18n.instant(key, params)
    };

    protected readonly values = computed(() => {
        const report = this.store.report();
        return report ? ReportFilterConverter.toValues(report.definition, this.store.chosen()) : {};
    });

    protected readonly blocks = computed(() => {
        const report = this.store.report();
        const data = this.store.data();
        if (!report || !data) {
            return null;
        }
        const results = new Map(data.results.map(result => [result.id, result]));
        return report.definition.blocks.map(block =>
            ReportViewConverter.toView(block, results.get(block.id), this.context)
        );
    });

    protected readonly summary = computed(() => {
        const report = this.store.report();
        return report
            ? ReportFilterConverter.toSummary(
                  report.definition,
                  this.store.options() ?? {},
                  this.store.chosen(),
                  this.context.translate
              )
            : [];
    });

    public constructor() {
        this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(params => {
            const idProject = Number(params.get('idProject'));
            this.idProject.set(idProject);
            this.store.load(
                idProject,
                Number(params.get('idReport')),
                this.route.snapshot.queryParamMap.get('filters')
            );
        });
    }

    protected onFilter({ id, value }: ReportFilterChange): void {
        this.store.setFilter(id, value);
        this.writeAddress();
    }

    protected onReset(): void {
        this.store.resetFilters();
        this.writeAddress();
    }

    protected onSaveFilters(): void {
        if (this.isSavingFilters()) {
            return;
        }
        this.isSavingFilters.set(true);
        this.store
            .saveFilters$()
            .pipe(finalize(() => this.isSavingFilters.set(false)))
            .subscribe({
                next: () => {
                    this.writeAddress();
                    this.toast.showSuccess('REPORT.FILTERS_SAVED');
                },
                error: (error: HttpErrorResponse) => {
                    this.writeAddress();
                    this.toast.showError(ApiError.translateKeyOf(error) ?? 'error.internal');
                }
            });
    }

    protected onChanged(report: Report): void {
        this.store.setReport(report);
        this.writeAddress();
    }

    protected onLeft(): void {
        void this.router.navigate(['/project', this.idProject(), 'report']);
    }

    /** Keeps the filters in the address. */
    private writeAddress(): void {
        const report = this.store.report();
        if (!report) {
            return;
        }
        const filters = ReportFilterConverter.toParam(report.definition, this.store.chosen());
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { filters },
            queryParamsHandling: 'merge',
            replaceUrl: true
        });
    }
}
