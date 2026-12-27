import {
    ChangeDetectionStrategy,
    Component,
    ViewEncapsulation,
    computed,
    input
} from '@angular/core';
import { UiMeterLevel, UiMeterLevels } from './meter-level';

/**
 * Thin bar of how much is used: neutral, amber from 80 %, red from 100 %.
 * Without a `label` it is decorative and the text next to it carries the value.
 */
@Component({
    selector: 'ui-meter',
    standalone: false,
    templateUrl: './meter.component.html',
    // Styles are global (src/app/ui/ui.styles.scss); no styleUrl by design.
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    host: {
        'class': 'ui-meter',
        '[class.ui-meter--block]': 'isBlock()',
        '[class.ui-meter--warn]': 'level() === UiMeterLevel.Warn',
        '[class.ui-meter--bad]': 'level() === UiMeterLevel.Bad',
        '[attr.role]': "label() ? 'meter' : null",
        '[attr.aria-hidden]': "label() ? null : 'true'",
        '[attr.aria-label]': 'label() || null',
        '[attr.aria-valuemin]': 'label() ? 0 : null',
        '[attr.aria-valuemax]': 'label() ? 100 : null',
        '[attr.aria-valuenow]': 'label() ? rounded(filled()) : null',
        '[attr.aria-valuetext]': "label() ? rounded(value()) + '%' : null"
    }
})
export class UiMeterComponent {
    /** Used share in percent; may go over 100. */
    public readonly value = input.required<number>();
    /** Fills the width of the parent instead of the fixed one. */
    public readonly isBlock = input(false);
    /** Accessible name. */
    public readonly label = input<string>();

    protected readonly UiMeterLevel = UiMeterLevel;
    protected readonly level = computed(() => UiMeterLevels.fromPercent(this.value()));
    protected readonly filled = computed(() => Math.max(0, Math.min(100, this.value())));

    protected rounded(percent: number): number {
        return Math.round(percent);
    }
}
