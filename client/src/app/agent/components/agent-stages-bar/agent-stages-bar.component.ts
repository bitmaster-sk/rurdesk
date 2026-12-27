import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { STAGE_STATUS_KEY } from '../../constants/agent-stage-status.constants';
import { AgentStageProgress } from '../../model/agent-run.model';
import { STAGE_LABELS } from '../../model/agent-stage.enum';

@Component({
    selector: 'app-agent-stages-bar',
    templateUrl: './agent-stages-bar.component.html',
    styleUrls: ['./agent-stages-bar.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgentStagesBarComponent {
    public readonly stages = input.required<Pick<AgentStageProgress, 'stage' | 'status'>[]>();

    private readonly i18n = inject(I18nService);

    protected readonly description = computed(() =>
        this.stages()
            .map(({ stage, status }) => {
                const name = (STAGE_LABELS as Record<string, string>)[stage] ?? stage;
                const state = STAGE_STATUS_KEY[status] ?? status;
                return `${this.i18n.instant(name)}: ${this.i18n.instant(state)}`;
            })
            .join(' · ')
    );
}
