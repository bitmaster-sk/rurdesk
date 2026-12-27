import { ChangeDetectionStrategy, Component, ViewEncapsulation, input } from '@angular/core';

const ALL_GOOD_ICON = 'circle-check';

/**
 * One quiet line for a place where nothing needs attention. The default check
 * is green, any other icon is neutral.
 */
@Component({
    selector: 'ui-calm',
    standalone: false,
    templateUrl: './calm.component.html',
    // Styles are global (src/app/ui/ui.styles.scss); no styleUrl by design.
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    host: {
        'class': 'ui-calm',
        '[class.ui-calm--good]': 'icon() === ALL_GOOD_ICON'
    }
})
export class UiCalmComponent {
    /** Tabler icon name. */
    public readonly icon = input(ALL_GOOD_ICON);

    protected readonly ALL_GOOD_ICON = ALL_GOOD_ICON;
}
