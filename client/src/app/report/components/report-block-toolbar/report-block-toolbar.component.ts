import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';

/** What can be done with one block of an edited report. */
@Component({
    selector: 'app-report-block-toolbar',
    templateUrl: './report-block-toolbar.component.html',
    styleUrl: './report-block-toolbar.component.scss',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReportBlockToolbarComponent {
    public readonly name = input.required<string>();
    public readonly width = input.required<number>();
    public readonly widths = input.required<number[]>();
    public readonly isFirst = input.required<boolean>();
    public readonly isLast = input.required<boolean>();
    public readonly canDrag = input.required<boolean>();
    public readonly isDisabled = input<boolean>(false);

    public readonly edited = output<void>();
    /** One place earlier (`-1`) or later (`1`). */
    public readonly moved = output<number>();
    public readonly resized = output<number>();
    public readonly deleted = output<void>();

    protected readonly menu = computed<UiMenuItem[]>(() => [
        {
            labelKey: 'REPORT.EDIT.MOVE_EARLIER',
            icon: 'arrow-up',
            isDisabled: this.isFirst(),
            command: () => this.moved.emit(-1)
        },
        {
            labelKey: 'REPORT.EDIT.MOVE_LATER',
            icon: 'arrow-down',
            isDisabled: this.isLast(),
            command: () => this.moved.emit(1)
        },
        {
            labelKey: 'REPORT.EDIT.WIDTH',
            items: this.widths().map(width => ({
                labelKey: `REPORT.WIDTH.${width}`,
                isChecked: width === this.width(),
                command: () => this.resized.emit(width)
            }))
        },
        { separator: true },
        {
            labelKey: 'REPORT.EDIT.DELETE',
            icon: 'trash',
            command: () => this.deleted.emit()
        }
    ]);
}
