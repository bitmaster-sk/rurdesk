import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { AgentPhaseView } from 'src/app/agent/entity/agent-phase-view';
import { PhaseBadgeSeverity } from 'src/app/agent/model/agent-phase.enum';
import { AgentRun } from 'src/app/agent/model/agent-run.model';
import { IssueInfoSection } from 'src/app/issue/constants/issue-info-section.enum';
import { IssueDetailsRequest } from 'src/app/issue/entity/issue-details-request.entity';
import { TrackerControlVariant } from 'src/app/shared/tracker/constants/tracker-control-variant.enum';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';
import { UiSaveState } from 'src/app/ui/components/save-status/save-status-chip.component';

interface RunPhase {
    labelKey: string;
    severity: PhaseBadgeSeverity;
    isLive: boolean;
}

/** The top bar of a task on a phone: the way back, the state of the agent run, the timer and the actions. */
@Component({
    selector: 'app-issue-phone-bar',
    templateUrl: './issue-phone-bar.component.html',
    styleUrls: ['./issue-phone-bar.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class IssuePhoneBarComponent {
    public readonly backLink = input.required<unknown[]>();
    public readonly backQueryParams = input<Record<string, unknown> | null>(null);
    public readonly actions = input<UiMenuItem[]>([]);
    public readonly saveStatus = input<UiSaveState>(UiSaveState.Idle);
    public readonly run = input<AgentRun | null>(null);

    public readonly detailsRequested = output<IssueDetailsRequest>();

    protected readonly TrackerControlVariant = TrackerControlVariant;

    protected readonly phase = computed<RunPhase | null>(() => {
        const run = this.run();
        return run
            ? {
                  labelKey: AgentPhaseView.labelKey(run),
                  severity: AgentPhaseView.severity(run),
                  isLive: AgentPhaseView.isLive(run)
              }
            : null;
    });

    protected onRunRequest(event: Event): void {
        this.detailsRequested.emit({
            section: IssueInfoSection.Development,
            origin: event.currentTarget as HTMLElement
        });
    }
}
