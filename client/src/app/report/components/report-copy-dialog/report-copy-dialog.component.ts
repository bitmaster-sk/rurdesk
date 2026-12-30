import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    inject,
    input,
    linkedSignal,
    output,
    signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs/operators';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { ReportApi } from '../../api/report.api.service';
import { Report, ReportDefinition } from '../../model/report.model';

const MAX_NAME_LENGTH = 100;

/** Saves the given content as a new private report. */
@Component({
    selector: 'app-report-copy-dialog',
    templateUrl: './report-copy-dialog.component.html',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReportCopyDialogComponent {
    public readonly report = input.required<Report>();
    /** The content of the copy; it can differ from the saved one. */
    public readonly definition = input.required<ReportDefinition>();

    public readonly copied = output<Report>();
    public readonly closed = output<void>();

    private readonly api = inject(ReportApi);
    private readonly i18n = inject(I18nService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly maxNameLength = MAX_NAME_LENGTH;
    protected readonly isBusy = signal(false);
    protected readonly name = linkedSignal(() => {
        const name = this.i18n.instant('REPORT.COPY_NAME', { name: this.report().name });
        return [...name].slice(0, MAX_NAME_LENGTH).join('');
    });

    protected onSave(): void {
        const name = this.name().trim();
        if (!name || this.isBusy()) {
            return;
        }
        const { idProject, description } = this.report();
        this.isBusy.set(true);
        this.api
            .insert$({
                idProject,
                name,
                description,
                isShared: false,
                definition: this.definition()
            })
            .pipe(
                finalize(() => this.isBusy.set(false)),
                takeUntilDestroyed(this.destroyRef)
            )
            .subscribe({ next: report => this.copied.emit(report), error: () => {} });
    }
}
