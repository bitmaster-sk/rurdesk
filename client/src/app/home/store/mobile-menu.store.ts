import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationCancel, NavigationEnd, NavigationSkipped, Router } from '@angular/router';
import { filter } from 'rxjs';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';

/** Whether the side menu is open as a sheet on a phone; every navigation closes it. */
@Injectable({ providedIn: 'root' })
export class MobileMenuStore {
    private readonly isPhone = inject(UiViewportService).isPhone;
    private readonly isRequested = signal(false);

    public readonly isOpen = computed(() => this.isPhone() && this.isRequested());

    public constructor() {
        // Not when the window turns back into a phone.
        effect(() => {
            if (!this.isPhone()) {
                this.close();
            }
        });
        inject(Router)
            .events.pipe(
                filter(
                    event =>
                        event instanceof NavigationEnd ||
                        event instanceof NavigationSkipped ||
                        event instanceof NavigationCancel
                ),
                takeUntilDestroyed()
            )
            .subscribe(() => this.close());
    }

    public open(): void {
        this.isRequested.set(this.isPhone());
    }

    public close(): void {
        this.isRequested.set(false);
    }
}
