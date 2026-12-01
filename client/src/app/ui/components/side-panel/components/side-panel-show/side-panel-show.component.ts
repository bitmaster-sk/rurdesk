import {
    ChangeDetectionStrategy,
    Component,
    ViewEncapsulation,
    inject,
    input
} from '@angular/core';
import { UiViewportService } from '../../../../service/ui-viewport.service';
import { UiListDetailDirective } from '../../list-detail.directive';
import { SidePanelControl } from '../../side-panel.store';

/**
 * Brings a hidden `ui-side-panel` back; sits first in the content header and is there only while
 * the panel is hidden. On a phone it is the way back to the list of `[uiListDetail]`.
 */
@Component({
    selector: 'ui-side-panel-show',
    standalone: false,
    templateUrl: './side-panel-show.component.html',
    // Styles are global (side-panel-show.styles.scss); no styleUrl by design.
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    host: { class: 'ui-side-panel-show' }
})
export class UiSidePanelShowComponent {
    protected readonly control = inject(SidePanelControl);
    protected readonly listDetail = inject(UiListDetailDirective, { optional: true });
    protected readonly isPhone = inject(UiViewportService).isPhone;

    public readonly label = input.required<string>();
}
