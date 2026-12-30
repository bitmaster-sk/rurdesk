import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** Asks what to do with an edit that could not be saved over the report. */
@Component({
    selector: 'app-report-conflict-dialog',
    templateUrl: './report-conflict-dialog.component.html',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReportConflictDialogComponent {
    /** There is no report to save to any more. */
    public readonly isGone = input.required<boolean>();
    public readonly canCopy = input.required<boolean>();

    public readonly overwritten = output<void>();
    public readonly copied = output<void>();
    public readonly closed = output<void>();
}
