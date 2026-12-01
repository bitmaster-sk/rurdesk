import { Injectable, computed, inject, signal } from '@angular/core';
import {
    SidePanelControl,
    SidePanelStore
} from 'src/app/ui/components/side-panel/side-panel.store';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';

/**
 * The wiki's reading width and its page tree. The tree is the shared secondary panel and hides with
 * it; in a narrow window without touch it is an overlay, closed until it is opened.
 */
@Injectable({ providedIn: 'root' })
export class WikiLayoutStore implements SidePanelControl {
    private static readonly fullWidthKey = 'wiki.fullWidth';
    private static readonly overlayQuery = '(min-width: 769px) and (max-width: 64rem)';

    private readonly panel = inject(SidePanelStore);
    private readonly viewport = inject(UiViewportService);

    private readonly fullWidthState = signal(this.readFlag(WikiLayoutStore.fullWidthKey));
    private readonly overlayTreeOpen = signal(false);
    private readonly isNarrow = signal(false);

    public readonly isFullWidth = this.fullWidthState.asReadonly();
    public readonly isOverlay = computed(() => this.isNarrow() && !this.viewport.isTablet());
    public readonly isHidden = computed(() =>
        this.isOverlay() ? !this.overlayTreeOpen() : this.panel.isHidden()
    );

    public constructor() {
        const media =
            typeof window !== 'undefined' && typeof window.matchMedia === 'function'
                ? window.matchMedia(WikiLayoutStore.overlayQuery)
                : null;
        if (media) {
            this.isNarrow.set(media.matches);
            media.addEventListener('change', event => {
                this.isNarrow.set(event.matches);
                this.overlayTreeOpen.set(false);
            });
        }
    }

    public toggleFullWidth(): void {
        const isFullWidth = !this.fullWidthState();
        this.fullWidthState.set(isFullWidth);
        this.writeFlag(WikiLayoutStore.fullWidthKey, isFullWidth);
    }

    public hide(): void {
        if (this.isOverlay()) {
            this.overlayTreeOpen.set(false);
            return;
        }
        this.panel.hide();
    }

    public show(): void {
        if (this.isOverlay()) {
            this.overlayTreeOpen.set(true);
            return;
        }
        this.panel.show();
    }

    /** A navigation closes the overlay tree; the wide-screen panel stays as it is. */
    public closeOverlayTree(): void {
        this.overlayTreeOpen.set(false);
    }

    private readFlag(key: string): boolean {
        try {
            return localStorage.getItem(key) === 'true';
        } catch {
            return false;
        }
    }

    private writeFlag(key: string, value: boolean): void {
        try {
            localStorage.setItem(key, String(value));
        } catch {
            return;
        }
    }
}
