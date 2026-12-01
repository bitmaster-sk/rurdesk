export abstract class UiRestoreFocus {
    /** Where focus returns after an overlay opened from `origin`: its focused descendant, itself
     *  if focusable, else its first focusable descendant, else `origin`. */
    public static target(origin: HTMLElement): HTMLElement {
        const active = document.activeElement;
        if (active instanceof HTMLElement && origin.contains(active)) {
            return active;
        }
        if (origin.matches?.('button, a[href], [tabindex]')) {
            return origin;
        }
        return origin.querySelector<HTMLElement>('button, a[href], [tabindex]') ?? origin;
    }
}
