import { Injectable, WritableSignal, computed, inject, signal } from '@angular/core';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';

const DESKTOP_KEY = 'sideMenuCollapsed';
const TABLET_KEY = 'sideMenuCollapsedTablet';

/**
 * Whether the side menu is folded to an icon rail. A tablet starts with the rail and a desktop with
 * the full menu; each remembers its own choice across reloads. A phone has no rail.
 */
@Injectable({ providedIn: 'root' })
export class SideMenuStore {
    private readonly viewport = inject(UiViewportService);

    private readonly isCollapsedOnDesktop = signal(SideMenuStore.read(DESKTOP_KEY, false));
    private readonly isCollapsedOnTablet = signal(SideMenuStore.read(TABLET_KEY, true));

    public readonly isCollapsed = computed(
        () =>
            !this.viewport.isPhone() &&
            (this.viewport.isTablet() ? this.isCollapsedOnTablet() : this.isCollapsedOnDesktop())
    );

    public toggle(): void {
        if (this.viewport.isPhone()) {
            return;
        }
        if (this.viewport.isTablet()) {
            SideMenuStore.flip(this.isCollapsedOnTablet, TABLET_KEY);
        } else {
            SideMenuStore.flip(this.isCollapsedOnDesktop, DESKTOP_KEY);
        }
    }

    private static flip(state: WritableSignal<boolean>, key: string): void {
        state.update(isCollapsed => !isCollapsed);
        try {
            localStorage.setItem(key, state() ? '1' : '0');
        } catch {
            /* best-effort: the choice still holds for this visit */
        }
    }

    private static read(key: string, fallback: boolean): boolean {
        try {
            const saved = localStorage.getItem(key);
            return saved === null ? fallback : saved === '1';
        } catch {
            return fallback;
        }
    }
}
