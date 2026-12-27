import { ChangeDetectionStrategy, Component, ViewEncapsulation, input } from '@angular/core';

/**
 * Centred placeholder for a place with no data: icon, title, projected text and
 * an optional `[uiEmptyAction]`. The module of the caller provides the icon.
 */
@Component({
    selector: 'ui-empty',
    standalone: false,
    templateUrl: './empty.component.html',
    // Styles are global (src/app/ui/ui.styles.scss); no styleUrl by design.
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    host: {
        'class': 'ui-empty',
        // A static `title` would stay on the host as a native browser tooltip.
        '[attr.title]': 'null'
    }
})
export class UiEmptyComponent {
    /** Tabler icon name. */
    public readonly icon = input.required<string>();
    public readonly title = input<string>();
}
