import { DestroyRef, Injectable, Signal, inject, signal } from '@angular/core';

const PHONE_QUERY = '(max-width: 768px)';
// The pointer keeps notebooks out: zoom, scaling and smaller windows make them as narrow as a tablet.
const TABLET_QUERY = '(min-width: 769px) and (max-width: 1199px) and (pointer: coarse)';

/** Which layout the window gets; what is neither a phone nor a tablet is a desktop. */
@Injectable({ providedIn: 'root' })
export class UiViewportService {
    private readonly destroyRef = inject(DestroyRef);

    public readonly isPhone = this.watch(PHONE_QUERY);
    public readonly isTablet = this.watch(TABLET_QUERY);

    private watch(query: string): Signal<boolean> {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
            return signal(false).asReadonly();
        }
        const media = window.matchMedia(query);
        const matches = signal(media.matches);
        const onChange = (event: MediaQueryListEvent): void => matches.set(event.matches);
        media.addEventListener('change', onChange);
        this.destroyRef.onDestroy(() => media.removeEventListener('change', onChange));
        return matches.asReadonly();
    }
}
