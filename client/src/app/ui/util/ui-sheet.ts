import { GlobalPositionStrategy, Overlay, OverlayConfig, OverlayRef } from '@angular/cdk/overlay';

const MAX_HEIGHT = '80dvh';
const MAX_HEIGHT_RATIO = 0.8;

/** The bottom sheet that menus, popovers, selects and date pickers open as on a phone. */
export abstract class UiSheet {
    public static config(overlay: Overlay): OverlayConfig {
        return {
            positionStrategy: overlay.position().global().left('0').bottom('0'),
            scrollStrategy: overlay.scrollStrategies.block(),
            hasBackdrop: true,
            backdropClass: 'ui-sheet-backdrop',
            panelClass: 'ui-sheet-pane',
            width: '100vw',
            maxHeight: MAX_HEIGHT
        };
    }

    /** Keeps an open sheet above the on-screen keyboard, which shrinks only the visual viewport. Returns the stop function. */
    public static followKeyboard(ref: OverlayRef): () => void {
        const viewport = typeof window === 'undefined' ? null : window.visualViewport;
        const strategy = ref.getConfig().positionStrategy;
        if (!viewport || !(strategy instanceof GlobalPositionStrategy)) {
            return () => {};
        }
        const place = (): void => {
            const covered = Math.max(
                0,
                Math.round(window.innerHeight - viewport.height - viewport.offsetTop)
            );
            strategy.bottom(`${covered}px`);
            ref.updateSize({
                maxHeight: covered
                    ? `${Math.floor(viewport.height * MAX_HEIGHT_RATIO)}px`
                    : MAX_HEIGHT
            });
            ref.updatePosition();
        };
        viewport.addEventListener('resize', place);
        viewport.addEventListener('scroll', place);
        place();
        return () => {
            viewport.removeEventListener('resize', place);
            viewport.removeEventListener('scroll', place);
        };
    }
}
