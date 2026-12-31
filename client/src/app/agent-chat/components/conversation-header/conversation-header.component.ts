import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    viewChild
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl } from '@angular/forms';
import { CostFormatter } from 'src/app/agent/entity/cost.formatter';
import { TokenFormatter } from 'src/app/agent/entity/token.formatter';
import { Project } from 'src/app/project/model/project.model';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';
import { UiConfirmDirective } from 'src/app/ui/directives/confirm.directive';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { AgentChatState } from 'src/app/agent-dialogue/constants/agent-chat-state.enum';
import { AgentChatStatus } from 'src/app/agent-dialogue/entity/agent-chat-status.entity';
import { AgentChatStatusConverter } from 'src/app/agent-dialogue/entity/agent-chat-status.converter';
import {
    AgentConversationDetail,
    AgentConversationSettings
} from 'src/app/agent-dialogue/model/agent-conversation.model';

/** Title, agent, agent status, model, effort, tokens and the projects a conversation reads. */
@Component({
    selector: 'app-conversation-header',
    templateUrl: './conversation-header.component.html',
    styleUrls: ['./conversation-header.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class ConversationHeaderComponent {
    public readonly detail = input.required<AgentConversationDetail>();
    /** The owner's projects, offered as context. */
    public readonly projects = input<Project[]>([]);
    /** Translation key of the last refused attach. */
    public readonly projectError = input<string | null>(null);

    public readonly attachProject = output<number>();
    public readonly detachProject = output<number>();
    public readonly pinChange = output<boolean>();
    /** The owner picked another model or effort; they cannot change while the agent answers. */
    public readonly settingsChange = output<AgentConversationSettings>();
    public readonly deleteConversation = output<void>();

    private readonly deleteConfirm = viewChild<UiConfirmDirective>('deleteConfirm');

    /** The model and projects then sit in a panel instead of the header. */
    protected readonly isPhone = inject(UiViewportService).isPhone;
    protected readonly isSettingsOpen = signal(false);

    protected readonly addProjectControl = new FormControl<number | null>(null);

    protected readonly isLocked = computed(() => this.detail().conversation.isLocked);

    protected readonly hasMain = computed(() =>
        this.detail().projects.some(project => project.isMain)
    );

    protected readonly isPinned = computed(() => this.detail().conversation.pinnedAt !== null);

    /** The actions on a phone, where the header has room for one button. */
    protected readonly menu = computed<UiMenuItem[]>(() => [
        {
            labelKey: 'AGENT_CHAT.CONVERSATION_SETTINGS',
            icon: 'adjustments-horizontal',
            command: () => this.isSettingsOpen.set(true)
        },
        {
            labelKey: this.isPinned() ? 'AGENT_CHAT.UNPIN' : 'AGENT_CHAT.PIN',
            icon: this.isPinned() ? 'pinned' : 'pin',
            command: () => this.pinChange.emit(!this.isPinned())
        },
        {
            labelKey: 'AGENT_CHAT.DELETE',
            icon: 'trash',
            command: () => this.deleteConfirm()?.open()
        }
    ]);

    protected readonly title = computed(() => this.detail().conversation.title.trim());

    protected readonly projectOptions = computed(() => {
        const attached = new Set(this.detail().projects.map(project => project.idProject));
        return this.projects().filter(project => !attached.has(project.idProject));
    });

    protected readonly tokens = computed(() =>
        TokenFormatter.format(this.detail().stats?.totalTokensUsed ?? 0)
    );

    protected readonly cost = computed(() => {
        const stats = this.detail().stats;
        return stats ? CostFormatter.format(stats.totalCostUsd, stats.costEstimated) : null;
    });

    protected readonly isCostEstimated = computed(
        () => this.detail().stats?.costEstimated ?? false
    );

    protected readonly status = computed<AgentChatStatus>(() =>
        AgentChatStatusConverter.toStatus(this.detail().agentStatus)
    );

    // A new object for every detail, so a reload after a refused change shows the stored settings again.
    protected readonly settings = computed<AgentConversationSettings>(() => {
        const { model, effort } = this.detail().conversation;
        return { model, effort };
    });

    protected readonly isAnswering = computed(
        () => this.status().state === AgentChatState.Answering
    );

    public constructor() {
        effect(() => {
            if (!this.isPhone()) {
                this.isSettingsOpen.set(false);
            }
        });
        this.addProjectControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(idProject => {
            if (idProject === null) {
                return;
            }
            this.attachProject.emit(idProject);
            this.addProjectControl.setValue(null, { emitEvent: false });
        });
    }
}
