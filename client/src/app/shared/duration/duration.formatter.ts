import { Duration, formatDuration } from 'date-fns';

const ops = {
    xSeconds: '{{count}}s',
    xMinutes: '{{count}}m',
    xHours: '{{count}}h'
};

const locale = {
    locale: {
        formatDistance: (token: string, count: number): string =>
            (ops as Record<string, string>)[token]?.replace('{{count}}', `${count}`) ?? ''
    }
};

export class DurationFormatter {
    public static durationToString(duration: Duration): string {
        return formatDuration(duration, locale);
    }

    public static millisecondsToString(milliseconds: number): string {
        const seconds = Math.round(milliseconds / 1000);
        if (seconds < 60) {
            return `${seconds}s`;
        }
        return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
    }

    /** At most two units; the seconds keep their width so a ticking time does not jump. */
    public static elapsedToString(seconds: number): string {
        const safe = Math.max(0, Math.floor(seconds));
        if (safe < 60) {
            return `${safe}s`;
        }
        const minutes = Math.floor(safe / 60);
        if (minutes < 60) {
            return `${minutes}m ${`${safe % 60}`.padStart(2, '0')}s`;
        }
        return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
    }

    /** At most two units, in days from one day up. */
    public static calendarToString(seconds: number): string {
        const minutes = Math.round(Math.max(0, seconds) / 60);
        if (minutes < 24 * 60) {
            const text = { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
            return DurationFormatter.durationToString(text) || '0m';
        }
        const hours = Math.round(minutes / 60);
        const rest = hours % 24;
        return `${Math.floor(hours / 24)}d${rest > 0 ? ` ${rest}h` : ''}`;
    }

    public static secondsToClock(seconds: number): string {
        const safe = Math.max(0, Math.floor(seconds));
        const parts = [Math.floor(safe / 3600), Math.floor((safe % 3600) / 60), safe % 60];
        return parts.map(part => `${part}`.padStart(2, '0')).join(':');
    }
}
