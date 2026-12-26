const MINUTES_PER: Record<string, number> = { d: 24 * 60, h: 60, m: 1 };

const LAG = /^([+-])?\s*(\d+(?:\.\d+)?\s*[dhm]\s*)+$/i;

export abstract class RelationLagConverter {
    /** Writes the lag with its sign, such as `+2d 4h`. */
    public static toText(lagMinutes: number | null): string | null {
        if (!lagMinutes) {
            return null;
        }
        let rest = Math.abs(lagMinutes);
        const parts: string[] = [];
        for (const [unit, minutes] of Object.entries(MINUTES_PER)) {
            const count = Math.floor(rest / minutes);
            rest %= minutes;
            if (count > 0) {
                parts.push(`${count}${unit}`);
            }
        }
        return `${lagMinutes < 0 ? '-' : '+'}${parts.join(' ')}`;
    }

    /** Reads a typed lag; a bare number is hours, `undefined` is a text it cannot read. */
    public static toMinutes(text: string): number | null | undefined {
        const value = text.trim();
        if (!value) {
            return null;
        }
        const hours = Number(value);
        if (Number.isFinite(hours)) {
            return Math.round(hours * MINUTES_PER['h']);
        }
        if (!LAG.test(value)) {
            return undefined;
        }
        const minutes = [...value.matchAll(/(\d+(?:\.\d+)?)\s*([dhm])/gi)].reduce(
            (sum, [, count, unit]) => sum + Number(count) * MINUTES_PER[unit.toLowerCase()],
            0
        );
        return Math.round(value.startsWith('-') ? -minutes : minutes);
    }
}
