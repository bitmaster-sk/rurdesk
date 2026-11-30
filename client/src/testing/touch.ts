const COARSE = /\(pointer:\s*coarse\)/g;
// Holds on every device, so the rest of the media query still decides.
const ALWAYS = '(min-width: 0px)';

function mediaRules(rules: CSSRuleList): CSSMediaRule[] {
    return [...rules].flatMap(rule => [
        ...(rule instanceof CSSMediaRule ? [rule] : []),
        ...(rule instanceof CSSGroupingRule ? mediaRules(rule.cssRules) : [])
    ]);
}

/** Makes `matchMedia` answer like a touch screen and returns the way back. */
export function applyTouchQueries(): () => void {
    const original = window.matchMedia;
    window.matchMedia = query => original.call(window, query.replace(COARSE, ALWAYS));
    return () => {
        window.matchMedia = original;
    };
}

/**
 * Applies the `(pointer: coarse)` styles of the rendered components and returns the way back. Only
 * the document of the spec changes: the touch emulation of the browser itself leaves
 * `(hover: none)` on for every spec that follows.
 */
export function applyTouchStyles(): () => void {
    const rules = [...document.styleSheets]
        .flatMap(sheet => mediaRules(sheet.cssRules))
        .filter(rule => rule.media.mediaText.search(COARSE) >= 0)
        .map(rule => ({ rule, mediaText: rule.media.mediaText }));
    if (rules.length === 0) {
        throw new Error('No (pointer: coarse) styles are rendered');
    }
    rules.forEach(({ rule, mediaText }) => {
        rule.media.mediaText = mediaText.replace(COARSE, ALWAYS);
    });
    return () =>
        rules.forEach(({ rule, mediaText }) => {
            rule.media.mediaText = mediaText;
        });
}
