// Holds on every device, so the rest of the media query still decides.
export const ALWAYS = '(min-width: 0px)';

function mediaRules(rules: CSSRuleList): CSSMediaRule[] {
    return [...rules].flatMap(rule => [
        ...(rule instanceof CSSMediaRule ? [rule] : []),
        ...(rule instanceof CSSGroupingRule ? mediaRules(rule.cssRules) : [])
    ]);
}

/**
 * Applies the styles behind a media feature of the device and returns the way back. Only the
 * document of the spec changes; emulation in the browser itself can outlive the spec.
 */
export function applyMediaStyles(feature: RegExp): () => void {
    const rules = [...document.styleSheets]
        .flatMap(sheet => mediaRules(sheet.cssRules))
        .filter(rule => rule.media.mediaText.search(feature) >= 0)
        .map(rule => ({ rule, mediaText: rule.media.mediaText }));
    if (rules.length === 0) {
        throw new Error(`No ${feature.source} styles are rendered`);
    }
    rules.forEach(({ rule, mediaText }) => {
        rule.media.mediaText = mediaText.replace(feature, ALWAYS);
    });
    return () =>
        rules.forEach(({ rule, mediaText }) => {
            rule.media.mediaText = mediaText;
        });
}

/** Applies the `(prefers-reduced-motion: reduce)` styles and returns the way back. */
export function applyReducedMotionStyles(): () => void {
    return applyMediaStyles(/\(prefers-reduced-motion:\s*reduce\)/g);
}

/** Applies the `print` styles and returns the way back. */
export function applyPrintStyles(): () => void {
    return applyMediaStyles(/\bprint\b/g);
}
