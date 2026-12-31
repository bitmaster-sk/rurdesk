import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { AgentChatStatusConverter } from 'src/app/agent-dialogue/entity/agent-chat-status.converter';
import {
    AgentConversationSettings,
    AgentDialogueChoice
} from 'src/app/agent-dialogue/model/agent-conversation.model';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { ReportAgentStore } from '../../store/report-agent.store';
import { ReportStore } from '../../store/report.store';

/** The drawer with the user's dialogue about the open report. */
@Component({
    selector: 'app-report-agent-panel',
    templateUrl: './report-agent-panel.component.html',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReportAgentPanelComponent {
    public readonly idProject = input.required<number>();

    protected readonly agent = inject(ReportAgentStore);
    protected readonly report = inject(ReportStore);
    protected readonly dialogue = this.agent.dialogue;
    protected readonly isPhone = inject(UiViewportService).isPhone;

    protected readonly choice = signal<AgentDialogueChoice | null>(null);

    protected readonly status = computed(() => {
        const detail = this.dialogue.detail();
        return detail && AgentChatStatusConverter.toStatus(detail.agentStatus);
    });
    // A new object for every detail, so a refused change shows the stored settings again.
    protected readonly settings = computed<AgentConversationSettings>(() => {
        const conversation = this.dialogue.detail()?.conversation;
        return { model: conversation?.model ?? null, effort: conversation?.effort ?? null };
    });

    protected onStart(): void {
        const choice = this.choice();
        if (choice) {
            this.agent.start(choice);
        }
    }
}
