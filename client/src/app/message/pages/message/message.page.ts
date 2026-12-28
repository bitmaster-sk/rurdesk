import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    ElementRef,
    inject,
    OnDestroy,
    OnInit,
    signal,
    viewChild,
    viewChildren
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { combineLatest, of, Subject, Subscription } from 'rxjs';
import { catchError, debounceTime, filter, map, switchMap, tap } from 'rxjs/operators';
import { User } from 'src/app/auth/model/user.model';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { Project } from 'src/app/project/model/project.model';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { ProjectApi } from 'src/app/project/api/project.api.service';
import { Abbreviation } from 'src/app/shared/abbreviation/abbreviation';
import { AttachmentScope } from 'src/app/shared/attachment/entity/attachment-scope.entity';
import { Notice } from 'src/app/shared/notice/model/notice.model';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { Team } from 'src/app/team/model/team.model';
import { TeamMemberStore } from 'src/app/team/team-member.store';
import { TeamApi } from 'src/app/team/api/team.api.service';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { UserApi } from 'src/app/user/api/user.api.service';
import { LinkScope } from 'src/app/link/service/link-scope.service';
import { MessageRecipientType } from '../../constant/message-recipient-type.enum';
import { Conversation } from '../../entity/conversation.entity';
import { ConversationGroup } from '../../entity/conversation-group.entity';
import { MessageApi } from '../../api/message.api.service';
import { MessageUnreadStore } from '../../store/message-unread.store';
import { Message } from '../../model/message.model';
import { MessageFormatter } from '../../formatter/message.formatter';
import { MessageKeyConverter } from '../../converter/message-key.converter';
import { LastConversationGuard } from '../../guards/last-conversation.guard';

@Component({
    selector: 'app-message',
    templateUrl: './message.page.html',
    styleUrls: ['./message.page.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false,
    providers: [LinkScope]
})
export class MessagePage implements OnInit, OnDestroy {
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    protected readonly isPhone = inject(UiViewportService).isPhone;
    private readonly messageApi = inject(MessageApi);
    private readonly unreadStore = inject(MessageUnreadStore);
    private readonly projectApi = inject(ProjectApi);
    private readonly teamApi = inject(TeamApi);
    private readonly userApi = inject(UserApi);
    private readonly authStore = inject(AuthStore);
    private readonly sNotice = inject(NoticeService);
    private readonly projectMemberStore = inject(ProjectMemberStore);
    private readonly teamMemberStore = inject(TeamMemberStore);
    private readonly linkScope = inject(LinkScope);

    private readonly msgList = viewChild<ElementRef<HTMLElement>>('msgList');
    private readonly msgListItems = viewChildren('msgListItems');

    /** The list of a phone, with no chat open. */
    protected readonly isOnList = signal(false);
    private readonly allGroups = signal<ConversationGroup[]>([]);
    protected readonly isLoadingChats = signal(true);
    protected readonly filter = signal('');
    /** Chats whose name holds the filter text; a group left with none is dropped. */
    protected readonly conversationGroups = computed<ConversationGroup[]>(() => {
        const text = this.filter().trim().toLocaleLowerCase();
        if (!text) {
            return this.allGroups();
        }
        return this.allGroups()
            .map(group => ({
                ...group,
                conversations: group.conversations.filter(c =>
                    c.name.toLocaleLowerCase().includes(text)
                )
            }))
            .filter(group => group.conversations.length > 0);
    });
    protected readonly messages = signal<Message[]>([]);
    protected readonly currentConversation = computed(() =>
        this.allGroups()
            .flatMap(group => group.conversations)
            .find(conversation => this.isOpen(conversation))
    );
    protected readonly idMessageEdit = signal<number | null>(null);
    protected readonly currentUserId = this.authStore.getUser().idUser;

    protected readonly MessageFormatter = MessageFormatter;

    private readonly idActiveRecipient = signal<number>(0);
    private readonly idActiveRecipientType = signal<MessageRecipientType | null>(null);

    // All users loaded for DM peer resolution
    private readonly allUsers = signal<User[]>([]);

    // Member lists from stores, converted to signals
    private readonly projectMembers = toSignal(this.projectMemberStore.users$, {
        initialValue: [] as User[]
    });
    private readonly teamMembers = toSignal(this.teamMemberStore.users$, {
        initialValue: [] as User[]
    });

    public readonly mentionCandidates = computed<User[]>(() => {
        const type = this.idActiveRecipientType();
        const id = this.idActiveRecipient();
        switch (type) {
            case MessageRecipientType.project:
                return this.projectMembers();
            case MessageRecipientType.team:
                return this.teamMembers();
            case MessageRecipientType.user: {
                const peer = this.allUsers().find(u => u.idUser === id);
                return peer ? [peer] : [];
            }
            default:
                return [];
        }
    });

    protected readonly isPeerDisabled = computed(
        () =>
            this.idActiveRecipientType() === MessageRecipientType.user &&
            this.allUsers().some(u => u.idUser === this.idActiveRecipient() && u.isActive === false)
    );

    protected readonly attachmentScope = computed<AttachmentScope | null>(() => {
        const idMessageRecipientType = this.idActiveRecipientType();
        return idMessageRecipientType === null
            ? null
            : { idMessageRecipientType, idRecipient: this.idActiveRecipient() };
    });

    private readonly unread = toSignal(this.unreadStore.unread$, {
        initialValue: new Map<string, Message[]>()
    });

    private readonly setAsReadSignal = new Subject<{
        idRecipient: number;
        idMessageRecipientType: MessageRecipientType;
    }>();
    private readonly subscriptions = new Subscription();

    private readonly scrollEffect = effect(() => {
        const items = this.msgListItems();
        if (items.length > 0) {
            this.scrollToBottom();
        }
    });

    private readonly openLastEffect = effect(() => {
        if (this.isOnList() && !this.isPhone()) {
            void this.router.navigateByUrl('/message', { replaceUrl: true });
        }
    });

    public ngOnInit(): void {
        // messages
        this.subscriptions.add(
            this.route.paramMap
                .pipe(
                    tap(params => {
                        this.isOnList.set(!params.get('idRecipient'));
                        const recipientId = Number(params.get('idRecipient'));
                        const recipientType = this.toRecipientType(
                            Number(params.get('idMessageRecipientType'))
                        );
                        this.idActiveRecipient.set(recipientId);
                        this.idActiveRecipientType.set(recipientType);
                        this.linkScope.idProject.set(
                            recipientType === MessageRecipientType.project ? recipientId : null
                        );
                        if (recipientType === MessageRecipientType.project) {
                            this.projectMemberStore.load(recipientId);
                        } else if (recipientType === MessageRecipientType.team) {
                            this.teamMemberStore.load(recipientId);
                        }
                    }),
                    switchMap(params => {
                        if (this.isOnList()) {
                            return of<Message[]>([]);
                        }
                        const idRecipient = Number(params.get('idRecipient'));
                        const idType = Number(params.get('idMessageRecipientType'));
                        const url = `/message/${idRecipient}/${idType}/view`;
                        // Remembered for the next /message only once it loads; a chat the user
                        // can no longer read is forgotten and leaves the next chats working.
                        return this.messageApi.load$(idRecipient, idType).pipe(
                            tap(() => {
                                if (this.toRecipientType(idType) !== null) {
                                    LastConversationGuard.save(url);
                                }
                            }),
                            catchError(() => {
                                LastConversationGuard.forget(url);
                                return of<Message[]>([]);
                            })
                        );
                    })
                )
                .subscribe(messages => {
                    this.messages.set(messages.reverse());
                    this.emitSetAsRead();
                })
        );

        // recipients
        this.subscriptions.add(
            combineLatest([this.projectApi.load$(), this.teamApi.loadMy$(), this.userApi.load$()])
                .pipe(
                    map(([projects, teams, users]) => ({
                        conversationGroups: this.toConversationGroups(projects, teams, users),
                        users
                    }))
                )
                .subscribe({
                    next: ({ conversationGroups, users }) => {
                        this.allGroups.set(conversationGroups);
                        this.allUsers.set(users);
                        this.isLoadingChats.set(false);
                    },
                    error: () => this.isLoadingChats.set(false)
                })
        );

        // live
        this.subscriptions.add(
            this.sNotice.Message.pipe(filter(notice => this.filterLiveMessage(notice))).subscribe(
                notice => {
                    if (notice.action === NoticeAction.Update) {
                        this.messages.update(msgs =>
                            msgs.map(m =>
                                m.idMessage === notice.payload.idMessage
                                    ? {
                                          ...m,
                                          message: notice.payload.message,
                                          updatedAt: notice.payload.updatedAt
                                      }
                                    : m
                            )
                        );
                        return;
                    }
                    this.messages.update(msgs =>
                        msgs.some(m => m.idMessage === notice.payload.idMessage)
                            ? msgs
                            : [...msgs, notice.payload]
                    );
                    this.emitSetAsRead();
                }
            )
        );

        // set read
        this.subscriptions.add(
            this.setAsReadSignal
                .pipe(
                    debounceTime(1000),
                    switchMap(({ idRecipient, idMessageRecipientType }) =>
                        this.messageApi
                            .markRead$(idRecipient, idMessageRecipientType)
                            .pipe(map(() => ({ idRecipient, idMessageRecipientType })))
                    )
                )
                .subscribe(({ idRecipient, idMessageRecipientType }) => {
                    const recipientKey =
                        idMessageRecipientType === MessageRecipientType.user
                            ? this.authStore.getUser().idUser
                            : idRecipient;
                    const creatorKey =
                        idMessageRecipientType === MessageRecipientType.user ? idRecipient : null;
                    this.unreadStore.remove(recipientKey, creatorKey, idMessageRecipientType);
                    this.messages.update(msgs => msgs.map(m => ({ ...m, isRead: true })));
                })
        );
    }

    public ngOnDestroy(): void {
        this.subscriptions.unsubscribe();
    }

    protected getUnreadCount(key: string): number {
        return this.unread().get(key)?.length ?? 0;
    }

    protected onFilterInput(event: Event): void {
        if (event.target instanceof HTMLInputElement) {
            this.filter.set(event.target.value);
        }
    }

    protected isOpen(conversation: Conversation): boolean {
        const [, idRecipient, idMessageRecipientType] = conversation.url;
        return (
            idRecipient === this.idActiveRecipient() &&
            idMessageRecipientType === this.idActiveRecipientType()
        );
    }

    protected isNewDay(index: number): boolean {
        if (index === 0) return true;
        const prev = this.messages()[index - 1];
        const curr = this.messages()[index];
        return new Date(prev.createdAt).toDateString() !== new Date(curr.createdAt).toDateString();
    }

    protected isContinuationMsg(index: number): boolean {
        if (index === 0) return false;
        const prev = this.messages()[index - 1];
        const curr = this.messages()[index];
        const sameAuthor = prev.creator.idUser === curr.creator.idUser;
        const withinFiveMinutes =
            new Date(curr.createdAt).getTime() - new Date(prev.createdAt).getTime() < 5 * 60 * 1000;
        return sameAuthor && withinFiveMinutes;
    }

    protected onMessage(message: string): void {
        const idMessageRecipientType = this.idActiveRecipientType();
        if (idMessageRecipientType === null) {
            return;
        }
        this.messageApi
            .insert$(this.idActiveRecipient(), idMessageRecipientType, message)
            .subscribe(savedMessage => {
                savedMessage.isRead = true;
                this.messages.update(msgs =>
                    msgs.some(m => m.idMessage === savedMessage.idMessage)
                        ? msgs
                        : [...msgs, savedMessage]
                );
            });
    }

    protected onEditRequest(message: Message): void {
        this.idMessageEdit.set(message.idMessage);
    }

    protected onEditCancel(): void {
        this.idMessageEdit.set(null);
    }

    protected onEditSave(message: Message, newText: string): void {
        this.messageApi.update$(message.idMessage, newText).subscribe(updated => {
            this.messages.update(msgs =>
                msgs.map(m =>
                    m.idMessage === updated.idMessage
                        ? { ...m, message: updated.message, updatedAt: updated.updatedAt }
                        : m
                )
            );
            this.idMessageEdit.set(null);
        });
    }

    private emitSetAsRead(): void {
        const idMessageRecipientType = this.idActiveRecipientType();
        if (idMessageRecipientType === null) {
            return;
        }
        this.setAsReadSignal.next({
            idRecipient: this.idActiveRecipient(),
            idMessageRecipientType
        });
    }

    private toRecipientType(value: number): MessageRecipientType | null {
        return value in MessageRecipientType ? value : null;
    }

    private toConversationGroups(
        projects: Project[],
        teams: Team[],
        users: User[]
    ): ConversationGroup[] {
        const currentUserId = this.authStore.getUser().idUser;
        return [
            {
                nameKey: 'PROJECT.CHATS',
                icon: 'messages',
                conversations: projects.map(p => ({
                    idRecipient: p.idProject,
                    idCreator: null,
                    idMessageRecipientType: MessageRecipientType.project,
                    name: p.name,
                    kindKey: 'MESSAGE.KIND.PROJECT',
                    color: p.color,
                    initials: Abbreviation.of(p.name),
                    url: ['/message', p.idProject, MessageRecipientType.project, 'view'],
                    unreadKey: MessageKeyConverter.toUnreadKey(
                        p.idProject,
                        null,
                        MessageRecipientType.project
                    )
                }))
            },
            {
                nameKey: 'TEAM.CHATS',
                icon: 'users',
                conversations: teams.map(t => ({
                    idRecipient: t.idTeam,
                    idCreator: null,
                    idMessageRecipientType: MessageRecipientType.team,
                    name: t.name,
                    kindKey: 'MESSAGE.KIND.TEAM',
                    color: t.color,
                    initials: Abbreviation.of(t.name),
                    url: ['/message', t.idTeam, MessageRecipientType.team, 'view'],
                    unreadKey: MessageKeyConverter.toUnreadKey(
                        t.idTeam,
                        null,
                        MessageRecipientType.team
                    )
                }))
            },
            {
                nameKey: 'DIRECT.CHATS',
                icon: 'user',
                conversations: users
                    .filter(u => !u.isAgent)
                    .sort((a, b) => Number(a.isActive === false) - Number(b.isActive === false))
                    .map(u => ({
                        idRecipient: currentUserId,
                        idCreator: u.idUser,
                        idMessageRecipientType: MessageRecipientType.user,
                        name: u.name,
                        kindKey: 'MESSAGE.KIND.DIRECT',
                        color: u.colorAvatarBg,
                        initials: u.avatarInitials ?? null,
                        url: ['/message', u.idUser, MessageRecipientType.user, 'view'],
                        unreadKey: MessageKeyConverter.toUnreadKey(
                            currentUserId,
                            u.idUser,
                            MessageRecipientType.user
                        ),
                        isDisabled: u.isActive === false
                    }))
            }
        ];
    }

    private scrollToBottom(): void {
        setTimeout(() => {
            const el = this.msgList()?.nativeElement;
            if (el) el.scrollTop = el.scrollHeight;
        }, 0);
    }

    private filterLiveMessage(notice: Notice<Message>): boolean {
        const idRecipient = this.idActiveRecipient();
        const idMessageRecipientType = this.idActiveRecipientType();
        if (idMessageRecipientType === MessageRecipientType.user) {
            return (
                notice.payload.idMessageRecipientType === MessageRecipientType.user &&
                notice.payload.creator.idUser === idRecipient
            );
        }
        return (
            notice.payload.idRecipient === idRecipient &&
            notice.payload.idMessageRecipientType === idMessageRecipientType
        );
    }
}
