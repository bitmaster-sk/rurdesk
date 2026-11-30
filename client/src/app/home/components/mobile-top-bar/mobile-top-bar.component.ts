import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TrackerControlVariant } from 'src/app/shared/tracker/constants/tracker-control-variant.enum';
import { ProjectSwitcherVariant } from '../../constants/project-switcher-variant.enum';
import { ProjectContextStore } from '../../store/project-context.store';

/** Bar at the top of a phone: the project and the section, and the running timer. */
@Component({
    selector: 'app-mobile-top-bar',
    templateUrl: './mobile-top-bar.component.html',
    styleUrls: ['./mobile-top-bar.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class MobileTopBarComponent {
    /** The menu item of the open page. */
    public readonly titleKey = input.required<string>();

    protected readonly TrackerControlVariant = TrackerControlVariant;
    protected readonly ProjectSwitcherVariant = ProjectSwitcherVariant;

    protected readonly idProject = inject(ProjectContextStore).idProject;
}
