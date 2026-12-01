import { ALWAYS, applyMediaStyles } from './media';

const COARSE = /\(pointer:\s*coarse\)/g;

/** Makes `matchMedia` answer like a touch screen and returns the way back. */
export function applyTouchQueries(): () => void {
    const original = window.matchMedia;
    window.matchMedia = query => original.call(window, query.replace(COARSE, ALWAYS));
    return () => {
        window.matchMedia = original;
    };
}

/**
 * Applies the `(pointer: coarse)` styles of the rendered components and returns the way back. The
 * touch emulation of the browser itself leaves `(hover: none)` on for every spec that follows.
 */
export function applyTouchStyles(): () => void {
    return applyMediaStyles(COARSE);
}
