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

    protected readonly lines = computed(() =>
        this.stages().map(({ stage, status }) => ({
            status,
            name: this.i18n.instant((STAGE_LABELS as Record<string, string>)[stage] ?? stage),
            statusText: this.i18n.instant(STAGE_STATUS_KEY[status] ?? status)
        }))
    );

    protected readonly description = computed(() =>
        this.lines()
            .map(line => `${line.name}: ${line.statusText}`)
            .join(' · ')
    );
}
