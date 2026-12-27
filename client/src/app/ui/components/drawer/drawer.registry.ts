import { Injectable } from '@angular/core';

export interface OpenDrawer {
    /** Closes the drawer in favour of another one and returns where the focus goes after that one. */
    giveWay(): Element | null;
}

/** Holds the one drawer that can be open at a time. */
@Injectable({ providedIn: 'root' })
export class UiDrawerRegistry {
    private current: OpenDrawer | null = null;

    /** Replaces the open drawer; returns where the focus goes when `drawer` closes. */
    public open(drawer: OpenDrawer): Element | null {
        const returnFocusTo = this.current ? this.current.giveWay() : document.activeElement;
        this.current = drawer;
        return returnFocusTo;
    }

    public release(drawer: OpenDrawer): void {
        if (this.current === drawer) {
            this.current = null;
        }
    }
}
