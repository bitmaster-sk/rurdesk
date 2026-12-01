import { Overlay, OverlayConfig } from '@angular/cdk/overlay';

/** The bottom sheet that menus and popovers open as on a phone. */
export abstract class UiSheet {
    public static config(overlay: Overlay): OverlayConfig {
        return {
            positionStrategy: overlay.position().global().left('0').bottom('0'),
            scrollStrategy: overlay.scrollStrategies.block(),
            hasBackdrop: true,
            backdropClass: 'ui-sheet-backdrop',
            panelClass: 'ui-sheet-pane',
            width: '100vw',
            maxHeight: '80dvh'
        };
    }
}
