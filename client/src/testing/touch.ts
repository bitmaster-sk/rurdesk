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

/** The visible controls inside `root` smaller than `min` px, named so a failing spec says which. */
export function smallTargets(
    root: ParentNode,
    min = 36,
    selector = 'button, a, [role="button"]'
): string[] {
    return [...root.querySelectorAll<HTMLElement>(selector)]
        .filter(target => {
            const { width, height } = target.getBoundingClientRect();
            return width > 0 && height > 0 && (width < min || height < min);
        })
        .map(target => {
            const { width, height } = target.getBoundingClientRect();
            const name =
                target.dataset['testid'] ??
                target.getAttribute('aria-label') ??
                target.textContent?.trim().slice(0, 30) ??
                target.tagName;
            return `${name} ${Math.round(width)}x${Math.round(height)}`;
        });
}
