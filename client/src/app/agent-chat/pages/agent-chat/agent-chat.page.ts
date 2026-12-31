import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    OnInit,
    computed,
    effect,
    inject,
    signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { combineLatest, Subject } from 'rxjs';
import { finalize, switchMap } from 'rxjs/operators';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { LinkScope } from 'src/app/link/service/link-scope.service';
import { ProjectApi } from 'src/app/project/api/project.api.service';
import { Project } from 'src/app/project/model/project.model';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { UiToastService } from 'src/app/ui/service/ui-toast.service';
import { ApiError } from 'src/app/shared/model/api-error.model';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { AgentConversationApi } from 'src/app/agent-dialogue/api/agent-conversation.api.service';
import { AgentConversationAuthor } from 'src/app/agent-dialogue/constants/agent-conversation-author.enum';
import {
    AgentConversation,
    AgentConversationListItem,
    AgentConversationSettings
} from 'src/app/agent-dialogue/model/agent-conversation.model';
import { AgentDialogueStore } from 'src/app/agent-dialogue/store/agent-dialogue.store';
import { AgentConversationUnreadStore } from '../../store/agent-conversation-unread.store';

/**
 * `/agent-chat` lists the owner's conversations, `?new=1` starts one and
 * `/agent-chat/:idConversation` opens one. The list holds every conversation; `?idProject=`, or
 * else the side menu's project, picks the project of a new one and puts its conversations first.
 */
@Component({
    selector: 'app-agent-chat',
    templateUrl: './agent-chat.page.html',
    styleUrls: ['./agent-chat.page.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false,
    providers: [LinkScope, AgentDialogueStore]
})
export class AgentChatPage implements OnInit {
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly api = inject(AgentConversationApi);
    private readonly projectApi = inject(ProjectApi);
    protected readonly store = inject(AgentDialogueStore);
    private readonly sNotice = inject(NoticeService);
    private readonly i18n = inject(I18nService);
    private readonly toast = inject(UiToastService);
    private readonly unreadStore = inject(AgentConversationUnreadStore);
    private readonly linkScope = inject(LinkScope);
    private readonly projectContext = inject(ProjectContextStore);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly idProject = signal<number | null>(null);
    protected readonly isNew = signal(false);
    protected readonly idConversation = this.store.idConversation;
    protected readonly conversations = signal<AgentConversationListItem[]>([]);
    /** Only the first load: later reloads keep the list in view. */
    protected readonly isListLoading = signal(true);
    protected readonly projects = signal<Project[]>([]);
    protected readonly idProjectOpen = computed(
        () => this.idProject() ?? this.projectContext.idProject()
    );
    protected readonly projectName = computed(
        () => this.projects().find(p => p.idProject === this.idProjectOpen())?.name ?? null
    );
    protected readonly projectError = signal<string | null>(null);
    /** The task draft the owner is editing into an issue. */
    protected readonly draftBody = signal<string | null>(null);

    private readonly isDraftRequesting = signal(false);

    // Context projects without a main one cannot be read, so the owner picks the main project first.
    protected readonly isMainRequired = computed(() => {
        const projects = this.store.detail()?.projects ?? [];
        return projects.length > 0 && !projects.some(project => project.isMain);
    });

    // Waits while a turn is under way or a draft is due.
    protected readonly canCreateTask = computed(() => {
        const conversation = this.store.detail()?.conversation;
        return (
            !!conversation &&
            conversation.idRun !== null &&
            conversation.taskDraftRequest === null &&
            !this.isMainRequired() &&
            !this.store.isTurnUnderway() &&
            !this.isDraftRequesting()
        );
    });

    private readonly listRequest = new Subject<void>();

    public constructor() {
        effect(() =>
            this.linkScope.idProject.set(this.store.detail()?.conversation.idProject ?? null)
        );
    }

    public ngOnInit(): void {
        this.listRequest
            .pipe(
                switchMap(() => this.api.load$()),
                takeUntilDestroyed(this.destroyRef)
            )
            .subscribe({
                next: list => {
                    this.conversations.set(list);
                    this.isListLoading.set(false);
                },
                error: () => this.isListLoading.set(false)
            });
        this.listRequest.next();

        this.projectApi.load$().subscribe(projects => this.projects.set(projects));

        this.sNotice.agentConversation$
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(notice => {
                if (notice.action === NoticeAction.Create) {
                    this.listRequest.next();
                }
            });

        // The first message titles the conversation.
        this.store.sent$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.listRequest.next();
            this.unreadStore.notifyChanged();
        });

        this.store.opened$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(detail => {
            if (AgentChatPage.isUnread(detail.conversation)) {
                this.markRead(detail.conversation.idConversation);
            }
        });

        // The owner is looking at it, so the reply never counts as unread.
        this.store.message$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(message => {
            if (message.author === AgentConversationAuthor.Agent) {
                this.markRead(message.idConversation);
            }
        });

        combineLatest([this.route.paramMap, this.route.queryParamMap])
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(([params, query]) => this.onRoute(params, query));
    }

    protected onCreated(conversation: AgentConversation): void {
        this.unreadStore.notifyChanged();
        this.listRequest.next();
        void this.router.navigate(['/agent-chat', conversation.idConversation], {
            queryParams: { idProject: this.idProject() }
        });
    }

    protected onAttachRefused(projects: Project[]): void {
        const names = projects.map(project => project.name).join(', ');
        this.toast.show({
            severity: 'error',
            detail: `${this.i18n.instant('AGENT_CHAT.NEW_FORM.PROJECTS_REFUSED', { names })} ${this.i18n.instant('error.agent_not_in_project')}`
        });
    }

    protected onAttachFailed(projects: Project[]): void {
        const names = projects.map(project => project.name).join(', ');
        this.toast.show({
            severity: 'error',
            detail: this.i18n.instant('AGENT_CHAT.NEW_FORM.PROJECTS_FAILED', { names })
        });
    }

    protected onAttachProject(idProject: number): void {
        const idConversation = this.idConversation();
        if (idConversation === null) {
            return;
        }
        this.projectError.set(null);
        this.api.insertProject$(idConversation, idProject).subscribe({
            next: () => {
                this.store.reload();
                this.listRequest.next();
            },
            error: (err: unknown) =>
                this.projectError.set(ApiError.translateKeyOf(err) ?? 'error.internal')
        });
    }

    protected onDetachProject(idProject: number): void {
        const idConversation = this.idConversation();
        if (idConversation === null) {
            return;
        }
        this.projectError.set(null);
        this.api.deleteProject$(idConversation, idProject).subscribe(() => {
            this.store.reload();
            this.listRequest.next();
        });
    }

    // The list and the top menu reorder; the header shows the new pin state.
    protected onPinConversation(idConversation: number, isPinned: boolean): void {
        this.api.setPinned$(idConversation, isPinned).subscribe(() => {
            this.listRequest.next();
            this.unreadStore.notifyChanged();
            if (this.idConversation() === idConversation) {
                this.store.reload();
            }
        });
    }

    // The header shows what was stored; a refusal (the agent started answering) shows the current model again.
    protected onChangeSettings(idConversation: number, settings: AgentConversationSettings): void {
        this.api.updateSettings$(idConversation, settings).subscribe({
            next: () => this.store.reload(),
            error: () => this.store.reload()
        });
    }

    // The list and the top menu drop it; the open one is left for the empty page.
    protected onDeleteConversation(idConversation: number): void {
        if (this.store.isDeleted(idConversation)) {
            return;
        }
        this.store.setDeleted(idConversation, true);
        // A refusal is already toasted by the error interceptor.
        this.api.delete$(idConversation).subscribe({
            next: () => {
                this.listRequest.next();
                this.unreadStore.notifyChanged();
                if (this.idConversation() === idConversation) {
                    void this.router.navigate(['/agent-chat'], {
                        queryParams: { idProject: this.idProject() }
                    });
                }
            },
            error: () => {
                this.store.setDeleted(idConversation, false);
                // Notices dropped while the delete was pending left the detail stale.
                if (this.idConversation() === idConversation) {
                    this.store.reload();
                }
            }
        });
    }

    // The draft arrives as an agent message; no issue run starts.
    protected onCreateTask(idMessage: number): void {
        const idConversation = this.idConversation();
        if (idConversation === null || !this.canCreateTask()) {
            return;
        }
        this.isDraftRequesting.set(true);
        this.store
            .requestTaskDraft$(idConversation, idMessage)
            .pipe(finalize(() => this.isDraftRequesting.set(false)))
            .subscribe();
    }

    protected onEditDraft(body: string): void {
        this.draftBody.set(body);
    }

    protected onDraftCancelled(): void {
        this.draftBody.set(null);
    }

    private onRoute(params: ParamMap, query: ParamMap): void {
        this.idProject.set(AgentChatPage.toId(query.get('idProject')));
        this.isNew.set(query.get('new') === '1');

        const idConversation = AgentChatPage.toId(params.get('idConversation'));
        if (idConversation !== this.idConversation()) {
            this.projectError.set(null);
            this.draftBody.set(null);
            this.store.open(idConversation);
        }
    }

    private markRead(idConversation: number): void {
        this.api.markRead$(idConversation).subscribe(() => {
            this.unreadStore.markRead();
            this.conversations.update(list =>
                list.map(c => (c.idConversation === idConversation ? { ...c, isUnread: false } : c))
            );
        });
    }

    private static isUnread(conversation: AgentConversation): boolean {
        const lastReply = conversation.lastAgentMessageAt;
        if (lastReply === null) {
            return false;
        }
        const readAt = conversation.readAt;
        return readAt === null || new Date(lastReply).getTime() > new Date(readAt).getTime();
    }

    private static toId(value: string | null): number | null {
        const id = Number(value);
        return value !== null && Number.isInteger(id) && id > 0 ? id : null;
    }
}
