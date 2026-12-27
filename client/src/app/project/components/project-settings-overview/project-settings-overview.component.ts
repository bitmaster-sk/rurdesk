import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { FROM_OVERVIEW_STATE } from '../../constants/project-settings-sections';
import { ProjectSettingsLink } from '../../entity/project-settings-section.entity';

/** The list of the settings sections that a phone shows instead of the panels. */
@Component({
    selector: 'app-project-settings-overview',
    templateUrl: './project-settings-overview.component.html',
    styleUrls: ['./project-settings-overview.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProjectSettingsOverviewComponent {
    public readonly sections = input.required<ProjectSettingsLink[]>();

    protected readonly fromOverview = FROM_OVERVIEW_STATE;
}
