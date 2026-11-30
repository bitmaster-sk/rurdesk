import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { MobileLocation } from '../../entity/mobile-location';
import { ProjectContextStore } from '../../store/project-context.store';

/**
 * The one shell around every signed-in page: side menu on the left, the routed page beside it. On a
 * phone the page sits between a top bar and a bottom bar.
 */
@Component({
    selector: 'app-shell-layout',
    templateUrl: './shell-layout.component.html',
    styleUrls: ['./shell-layout.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ShellLayoutComponent implements OnInit {
    private readonly router = inject(Router);
    private readonly projectContext = inject(ProjectContextStore);

    private readonly url = toSignal(
        this.router.events.pipe(
            filter((e): e is NavigationEnd => e instanceof NavigationEnd),
            map(e => e.urlAfterRedirects)
        ),
        { initialValue: this.router.url }
    );

    protected readonly isPhone = inject(UiViewportService).isPhone;

    protected readonly location = computed(() => MobileLocation.of(this.url()));

    public ngOnInit(): void {
        this.projectContext.load();
    }
}
