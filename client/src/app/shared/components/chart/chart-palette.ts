export interface ChartColors {
    /** Colors of the series in a fixed order. */
    series: string[];
    /** The color of "no value" and "other". */
    neutral: string;
}

// Neighbours stay apart for people with a color vision deficiency.
const SERIES_TOKENS = [
    '--ui-brand-500',
    '--ui-sky-600',
    '--ui-pink-800',
    '--ui-yellow-600',
    '--ui-purple-600',
    '--ui-orange-500',
    '--ui-blue-700',
    '--ui-teal-600',
    '--ui-purple-400',
    '--ui-pink-600',
    '--ui-blue-500',
    '--ui-red-500'
];
const NEUTRAL_TOKEN = '--ui-surface-400';

export abstract class ChartPalette {
    /** Reads the design tokens, because a canvas cannot use CSS variables. */
    public static read(): ChartColors {
        const style = getComputedStyle(document.documentElement);
        const token = (name: string): string => style.getPropertyValue(name).trim();
        return { series: SERIES_TOKENS.map(token), neutral: token(NEUTRAL_TOKEN) };
    }
}
