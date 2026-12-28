import {
    AfterViewInit,
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    viewChild
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { combineLatest, merge } from 'rxjs';
import { filter, first, startWith, switchMap } from 'rxjs/operators';
import { User } from 'src/app/auth/model/user.model';
import { MessageRecipientType } from 'src/app/message/constant/message-recipient-type.enum';
import { MessageAnchorReq, MessageApi } from 'src/app/message/api/message.api.service';
import { Message } from 'src/app/message/model/message.model';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { AttachmentLink } from 'src/app/shared/attachment/util/attachment-link';
import { AttachmentScope } from 'src/app/shared/attachment/entity/attachment-scope.entity';
import { TrackerService } from 'src/app/shared/tracker/tracker.service';
import { Track, TrackAuthor } from 'src/app/shared/tracker/model/track.model';
import { isToday, isYesterday, format } from 'date-fns';
import {
    CommentTimelineItem,
    TimelineFilter,
    TimelineDisplayItem,
    TimelineItem
} from '../../entity/timeline-item.entity';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { AgentRun, AgentStageProgress } from 'src/app/agent/model/agent-run.model';
import { AgentThinkingRow } from 'src/app/agent/entity/agent-thinking.entity';
import { AgentThinkingStore } from 'src/app/agent/store/agent-thinking.store';
import { ThinkingRowConverter } from './converter/thinking-row.converter';
import { MessageKind } from 'src/app/message/constant/message-kind.enum';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { WikiApi } from 'src/app/wiki/api/wiki.api.service';
import { WikiProposal } from 'src/app/wiki/model/wiki-proposal.model';
import { IssueHistoryApi } from 'src/app/issue/api/issue-history.api.service';
import {
    IssueHistory,
    IssueHistoryRes,
    IssueHistoryUser
} from 'src/app/issue/model/issue-history.model';
import { IssueHistoryLookups } from 'src/app/issue/entity/issue-history-group.entity';
import { StateStore } from 'src/app/state/store/state.store';
import { SeverityStore } from 'src/app/severity/store/severity.store';
import { IssueTypeStore } from 'src/app/issue-type/store/issue-type.store';
import { TagStore } from 'src/app/tag/store/tag.store';
import { HistoryGroupConverter } from './converter/history-group.converter';
import { AnchorThreadConverter } from './converter/anchor-thread.converter';
import { AnchorDraft, AnchorThread } from 'src/app/issue/entity/anchor-thread.entity';
import { ANCHOR_THREAD } from 'src/app/shared/mention/message-body/anchor-dom';
import { MessageSegmentParser } from 'src/app/shared/mention/message-segment.parser';
import { AgentFeedback } from 'src/app/agent/entity/agent-feedback.entity';
import { AgentFeedbackConverter } from 'src/app/agent/converter/agent-feedback.converter';

const FLASH_CLASS = 'anchor-flash';
const FLASH_MS = 2400;

interface FilterOption {
    type: 'all' | TimelineFilter;
    labelKey: string;
    icon?: string;
}

const FILTER_OPTIONS: FilterOption[] = [
    { type: 'all', labelKey: 'ISSUE.DETAIL.FILTER_ALL' },
    { type: 'comment', labelKey: 'ISSUE.DETAIL.FILTER_COMMENTS', icon: 'message' },
    { type: 'time', labelKey: 'ISSUE.DETAIL.FILTER_TIME', icon: 'clock' },
    { type: 'attachment', labelKey: 'ISSUE.DETAIL.FILTER_ATTACHMENTS', icon: 'paperclip' },
    { type: 'history', labelKey: 'ISSUE.HISTORY.FILTER', icon: 'history' }
];

@Component({
    selector: 'app-issue-activity-feed',
    templateUrl: './issue-activity-feed.component.html',
    styleUrls: ['./issue-activity-feed.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [AgentThinkingStore],
    standalone: false
})
export class IssueActivityFeedComponent implements AfterViewInit {
    public readonly idIssue = input.required<number>();
    public readonly idIssuePublic = input.required<number>();
    public readonly idProject = input.required<number>();
    public readonly pendingTrack = input<Track | null>(null);
    public readonly agentRun = input<AgentRun | null>(null);
    public readonly isSendingAgentFeedback = input<boolean>(false);

    public readonly approveAgentRun = output<void>();
    public readonly approveAgentRunMockup = output<string>();
    public readonly sendAgentFeedback = output<void>();

    private readonly scrollContainer = viewChild<ElementRef<HTMLDivElement>>('scrollContainer');

    private readonly i18n = inject(I18nService);

    private readonly messageApi = inject(MessageApi);
    private readonly wikiApi = inject(WikiApi);
    private readonly issueHistoryApi = inject(IssueHistoryApi);
    private readonly stateStore = inject(StateStore);
    private readonly severityStore = inject(SeverityStore);
    private readonly issueTypeStore = inject(IssueTypeStore);
    private readonly tagStore = inject(TagStore);
    private readonly trackerService = inject(TrackerService);
    private readonly sNotice = inject(NoticeService);
    private readonly projectMemberStore = inject(ProjectMemberStore);
    private readonly authStore = inject(AuthStore);
    private readonly thinkingStore = inject(AgentThinkingStore);
    private readonly destroyRef = inject(DestroyRef);
    protected readonly isPhone = inject(UiViewportService).isPhone;

    public readonly currentUserId = this.authStore.getUser().idUser;

    private readonly allItems = signal<TimelineItem[]>([]);
    private readonly liveItems = signal<TimelineItem[]>([]);
    private readonly proposalItems = signal<TimelineItem[]>([]);
    protected readonly usersMap = signal<Map<number, User>>(new Map());
    private readonly historyUsersMap = signal<Map<number, IssueHistoryUser>>(new Map());
    private readonly lookupMaps = signal<Omit<IssueHistoryLookups, 'users'>>({
        states: new Map(),
        severities: new Map(),
        issueTypes: new Map(),
        tags: new Map()
    });

    public readonly historyLookups = computed<IssueHistoryLookups>(() => ({
        ...this.lookupMaps(),
        users: this.historyUsersMap()
    }));

    public readonly activeFilters = signal<Set<TimelineFilter>>(new Set());
    protected readonly filterOptions = FILTER_OPTIONS;

    /** What the one filter button of a phone names; of several filters, the first. */
    protected readonly activeFilterOption = computed(() => {
        const filters = this.activeFilters();
        return (
            FILTER_OPTIONS.find(option => option.type !== 'all' && filters.has(option.type)) ??
            FILTER_OPTIONS[0]
        );
    });

    protected readonly filterMenu = computed<UiMenuItem[]>(() => {
        const active = this.activeFilterOption();
        return FILTER_OPTIONS.map(option => ({
            labelKey: option.labelKey,
            icon: option.icon,
            isChecked: option === active,
            command: () => this.onPickFilter(option.type)
        }));
    });
    public readonly idMessageEdit = signal<number | null>(null);

    public readonly displayItems = computed(() =>
        [...this.allItems(), ...this.liveItems(), ...this.proposalItems()].sort(
            (a, b) => a.date.getTime() - b.date.getTime()
        )
    );

    public readonly filteredItems = computed(() => {
        const filters = this.activeFilters();
        const items = this.displayItems();
        return filters.size === 0
            ? items
            : items.filter(
                  i =>
                      filters.has(i.type) ||
                      (filters.has('attachment') &&
                          i.type === 'comment' &&
                          AttachmentLink.hasAny(i.data.message))
              );
    });

    public readonly currentAgentStage = computed<AgentStageProgress | null>(() =>
        ThinkingRowConverter.toCurrentStage(this.agentRun())
    );

    public readonly agentCreator = computed<User | null>(() => {
        const idUserAgent = this.agentRun()?.idUserAgent;
        if (idUserAgent == null) {
            return null;
        }
        const member = this.usersMap().get(idUserAgent);
        if (member) {
            return member;
        }
        for (const item of [...this.displayItems()].reverse()) {
            if (item.type === 'comment' && item.data.creator.idUser === idUserAgent) {
                return item.data.creator;
            }
        }
        return null;
    });

    public readonly thinkingRowsByMessage = computed<Map<number, AgentStageProgress[]>>(() =>
        ThinkingRowConverter.toRowsByMessage(this.agentRun())
    );

    public readonly trailingThinkingRows = computed<AgentThinkingRow[]>(() =>
        ThinkingRowConverter.toTrailingRows(this.agentRun(), this.currentAgentStage())
    );

    private readonly liveThinkingKey = computed<string | null>(() => {
        const live = this.trailingThinkingRows().find(row => row.isLive);
        return live ? `${this.agentRun()?.idRun}:${live.stage.stage}` : null;
    });

    /** A thread being started from a selection; its composer shows under the range. */
    public readonly draft = signal<AnchorDraft | null>(null);
    public readonly expandedThreads = signal<ReadonlySet<number>>(new Set());
    /** Replies read in this session by expanding their thread. */
    private readonly readReplies = signal<ReadonlySet<number>>(new Set());
    /** Feed card to return to after jumping into its thread. */
    public readonly backTarget = signal<number | null>(null);

    // idMessage of the most recent plan-kind comment in the thread. Used by the
    // template to scope the Approve button to a single comment even after a
    // revision adds another plan message — without this, every plan-prefixed
    // agent message in history would render Approve while the run is awaiting
    // approval.
    public readonly idLatestPlanMessage = computed<number | null>(() => {
        let latestId: number | null = null;
        let latestTime = -Infinity;
        for (const item of this.displayItems()) {
            if (item.type !== 'comment') continue;
            const msg = item.data;
            if (
                msg.messageKind !== MessageKind.Design &&
                msg.messageKind !== MessageKind.ImplementationPlan
            )
                continue;
            const t = msg.createdAt.getTime();
            if (t > latestTime && msg.idMessage != null) {
                latestTime = t;
                latestId = msg.idMessage;
            }
        }
        return latestId;
    });

    public readonly mentionCandidates = computed(() => Array.from(this.usersMap().values()));

    protected readonly attachmentScope = computed<AttachmentScope>(() => ({
        idMessageRecipientType: MessageRecipientType.issue,
        idRecipient: this.idIssue()
    }));

    private readonly commentMessages = computed<Message[]>(() =>
        this.displayItems().flatMap(item => (item.type === 'comment' ? [item.data] : []))
    );

    /** Comments the agent has not been given yet; counted from every message, whatever the filter. */
    public readonly newAgentFeedback = computed<AgentFeedback>(() =>
        AgentFeedbackConverter.toNewFeedback(this.commentMessages(), this.agentRun())
    );

    /** The design waiting for review is approved on its mockup cards. */
    public readonly isLatestPlanWithMockups = computed(() => {
        const idLatestPlan = this.idLatestPlanMessage();
        const latestPlan =
            idLatestPlan === null ? undefined : this.messagesById().get(idLatestPlan);
        return (
            !!latestPlan &&
            MessageSegmentParser.parse(latestPlan.message).some(
                segment => segment.type === 'mockup'
            )
        );
    });

    public readonly messagesById = computed<Map<number, Message>>(
        () => new Map(this.commentMessages().map(message => [message.idMessage, message]))
    );

    public readonly threadsByParent = computed<Map<number, AnchorThread[]>>(() =>
        AnchorThreadConverter.toThreadsByParent(this.commentMessages())
    );

    public readonly unreadByThread = computed<Map<number, number>>(() => {
        const readReplies = this.readReplies();
        const expanded = this.expandedThreads();
        const unread = new Map<number, number>();
        for (const threads of this.threadsByParent().values()) {
            for (const thread of threads) {
                if (expanded.has(thread.idThread)) {
                    continue;
                }
                const count = thread.replies.filter(
                    reply => !reply.isRead && !readReplies.has(reply.idMessage)
                ).length;
                if (count > 0) {
                    unread.set(thread.idThread, count);
                }
            }
        }
        return unread;
    });

    public readonly displayGroups = computed<TimelineDisplayItem[]>(() => {
        const items = this.filteredItems();
        return items.map((item, i) => {
            const label = this.getDateLabel(item.date);
            const prevLabel = i > 0 ? this.getDateLabel(items[i - 1].date) : null;
            return {
                item,
                showSeparator: i === 0 || label !== prevLabel,
                dateLabel: label
            };
        });
    });

    public readonly isEmpty = computed(
        () => this.displayGroups().length === 0 && this.trailingThinkingRows().length === 0
    );

    private hasScrolled = false;
    private lastLiveThinkingKey: string | null = null;

    public constructor() {
        effect(() => this.thinkingStore.bind(this.agentRun()?.idRun ?? null));

        effect(() => {
            if (this.allItems().length > 0 && !this.hasScrolled) {
                this.hasScrolled = true;
                this.scrollToBottom();
            }
        });

        effect(() => {
            const key = this.liveThinkingKey();
            if (key !== null && key !== this.lastLiveThinkingKey) {
                this.scrollToBottom();
            }
            this.lastLiveThinkingKey = key;
        });

        effect(() => {
            const track = this.pendingTrack();
            if (!track?.tracked || !track.endAt) return;
            const endAt = track.endAt;
            this.liveItems.update(items => [
                ...items,
                { type: 'time', date: new Date(endAt), data: track }
            ]);
            this.scrollToBottom();
        });
    }

    public ngAfterViewInit(): void {
        this.projectMemberStore.load(this.idProject());

        const usersMap$ = this.projectMemberStore.usersMap$;
        const messages$ = this.messageApi.load$(this.idIssue(), MessageRecipientType.issue);
        const tracks$ = this.trackerService.loadTracks$({ idIssue: this.idIssue() });
        const history$ = this.issueHistoryApi.load$(this.idProject(), this.idIssuePublic());

        combineLatest([messages$, tracks$, history$, usersMap$])
            .pipe(first())
            .subscribe(([messages, tracks, history, usersMap]) => {
                this.usersMap.set(usersMap);
                this.setHistoryUsers(history);
                this.dropLoadedLiveComments(messages);
                this.allItems.set(this.mergeItems(messages, tracks, history.history));
                this.messageApi.markRead$(this.idIssue(), MessageRecipientType.issue).subscribe();
            });

        this.listenLookupMaps();
        this.listenHistoryChanges();
        this.listenTrackChange();
        this.listenTaskChanges();
        this.listenProposalChanges();
    }

    private dropLoadedLiveComments(loaded: Message[]): void {
        const loadedIds = new Set(loaded.map(message => message.idMessage));
        this.liveItems.update(items =>
            items.filter(item => item.type !== 'comment' || !loadedIds.has(item.data.idMessage))
        );
    }

    private listenLookupMaps(): void {
        combineLatest([
            this.stateStore.statesMapByProject$(this.idProject()).pipe(startWith(new Map())),
            this.severityStore.severitiesMap$.pipe(startWith(new Map())),
            this.issueTypeStore.issueTypesMap$.pipe(startWith(new Map())),
            this.tagStore.tagsMap$.pipe(startWith(new Map()))
        ])
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(([states, severities, issueTypes, tags]) =>
                this.lookupMaps.set({ states, severities, issueTypes, tags })
            );
    }

    private listenHistoryChanges(): void {
        merge(
            this.sNotice.issue$.pipe(filter(notice => notice.payload.idIssue === this.idIssue())),
            this.sNotice.relation$.pipe(
                filter(notice =>
                    notice.payload.some(
                        relation =>
                            relation.idProject === this.idProject() &&
                            [relation.from, relation.to].some(
                                ref => ref.idIssuePublic === this.idIssuePublic()
                            )
                    )
                )
            )
        )
            .pipe(
                switchMap(() => this.issueHistoryApi.load$(this.idProject(), this.idIssuePublic())),
                takeUntilDestroyed(this.destroyRef)
            )
            .subscribe(history => {
                this.setHistoryUsers(history);
                this.replaceHistoryItems(history.history);
            });
    }

    private listenProposalChanges(): void {
        this.sNotice.wikiProposal$
            .pipe(
                filter(notice => notice.payload.idIssue === this.idIssue()),
                startWith(null),
                switchMap(() => this.wikiApi.loadIssueProposals$(this.idIssue())),
                takeUntilDestroyed(this.destroyRef)
            )
            .subscribe(proposals =>
                this.proposalItems.set(
                    proposals.map(proposal => ({
                        type: 'wikiProposal' as const,
                        date: new Date(proposal.createAt),
                        data: proposal
                    }))
                )
            );
    }

    private listenTrackChange(): void {
        this.trackerService.tracksChanged$
            .pipe(
                switchMap(() => this.trackerService.loadTracks$({ idIssue: this.idIssue() })),
                takeUntilDestroyed(this.destroyRef)
            )
            .subscribe(tracks => this.replaceTimeItems(tracks));
    }

    private listenTaskChanges(): void {
        this.sNotice.Message.pipe(
            filter(
                notice =>
                    notice.payload.idMessageRecipientType === MessageRecipientType.issue &&
                    notice.payload.idRecipient === this.idIssue()
            ),
            takeUntilDestroyed(this.destroyRef)
        ).subscribe(notice => {
            if (notice.action === NoticeAction.Update) {
                this.applyUpdate({
                    ...notice.payload,
                    createdAt: new Date(notice.payload.createdAt)
                });
                return;
            }
            const msg = notice.payload;
            if (this.messagesById().has(msg.idMessage)) {
                return;
            }
            const item: CommentTimelineItem = {
                type: 'comment',
                date: new Date(msg.createdAt),
                // The notice carries the author's own read flag; for anyone else it is new.
                data: {
                    ...msg,
                    createdAt: new Date(msg.createdAt),
                    isRead: msg.creator.idUser === this.currentUserId
                }
            };
            this.liveItems.update(items => [...items, item]);
            if (!msg.anchor) {
                this.scrollToBottom();
                return;
            }
            const idThread = AnchorThreadConverter.threadOf(msg);
            if (this.expandedThreads().has(idThread)) {
                this.markThreadRead(idThread);
            }
        });
    }

    protected isFilterOn(type: 'all' | TimelineFilter): boolean {
        const filters = this.activeFilters();
        return type === 'all' ? filters.size === 0 : filters.has(type);
    }

    /** The menu of a phone holds one choice; it replaces whatever was set. */
    protected onPickFilter(type: 'all' | TimelineFilter): void {
        this.activeFilters.set(type === 'all' ? new Set() : new Set([type]));
    }

    public setFilter(type: 'all' | TimelineFilter): void {
        if (type === 'all') {
            this.activeFilters.set(new Set());
            return;
        }
        this.activeFilters.update(filters => {
            const next = new Set(filters);
            if (next.has(type)) {
                next.delete(type);
            } else {
                next.add(type);
            }
            if (next.size === 0) {
                return new Set();
            }
            return next;
        });
    }

    public onMessage(text: string): void {
        this.postComment(text, undefined, () => this.scrollToBottom());
    }

    public onAnchorRequest(draft: AnchorDraft): void {
        this.draft.set(draft);
    }

    public onDraftCancel(): void {
        this.draft.set(null);
    }

    public onDraftSend(text: string): void {
        const draft = this.draft();
        if (!draft) {
            return;
        }
        this.postComment(
            text,
            {
                idParentMessage: draft.idParentMessage,
                anchorLineStart: draft.lineStart,
                anchorLineEnd: draft.lineEnd,
                anchorQuote: draft.quote
            },
            message => {
                this.draft.set(null);
                this.expandThread(AnchorThreadConverter.threadOf(message));
            }
        );
    }

    public onThreadReply(event: { thread: AnchorThread; text: string }): void {
        this.postComment(event.text, { idThreadMessage: event.thread.idThread });
    }

    public onThreadToggle(idThread: number): void {
        if (this.expandedThreads().has(idThread)) {
            // Replies that arrived while the thread was open have been seen.
            this.markThreadRead(idThread);
            this.expandedThreads.update(ids => new Set([...ids].filter(id => id !== idThread)));
            return;
        }
        this.expandThread(idThread);
    }

    /** Opens the thread of a feed card, scrolls to it and flashes its text. */
    public onOpenThread(reply: Message): void {
        const idThread = AnchorThreadConverter.threadOf(reply);
        const idParent = reply.anchor?.idParentMessage;
        const isParentShown = this.filteredItems().some(
            item => item.type === 'comment' && item.data.idMessage === idParent
        );
        if (!isParentShown) {
            this.activeFilters.set(new Set());
        }
        this.expandThread(idThread);
        this.backTarget.set(reply.idMessage);
        setTimeout(() => {
            const container = this.scrollContainer()?.nativeElement;
            container
                ?.querySelector(`#anchor-thread-${idThread}`)
                ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            const marks = Array.from(
                container?.querySelectorAll(`[${ANCHOR_THREAD}="${idThread}"]`) ?? []
            );
            for (const mark of marks) {
                mark.classList.add(FLASH_CLASS);
            }
            setTimeout(() => marks.forEach(mark => mark.classList.remove(FLASH_CLASS)), FLASH_MS);
        });
    }

    public onBack(): void {
        const idMessage = this.backTarget();
        this.backTarget.set(null);
        this.scrollContainer()
            ?.nativeElement.querySelector(`#anchor-card-${idMessage}`)
            ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }

    /** Keys comments by id so reloads preserve rendered card state. */
    public trackItem(item: TimelineItem): TimelineItem | string {
        return item.type === 'comment' ? `comment:${item.data.idMessage}` : item;
    }

    private expandThread(idThread: number): void {
        this.expandedThreads.update(ids => new Set([...ids, idThread]));
        this.markThreadRead(idThread);
    }

    private markThreadRead(idThread: number): void {
        const readReplies = this.readReplies();
        const unseen = [...this.threadsByParent().values()]
            .flat()
            .find(candidate => candidate.idThread === idThread)
            ?.replies.filter(reply => !reply.isRead && !readReplies.has(reply.idMessage));
        if (!unseen?.length) {
            return;
        }
        this.readReplies.update(ids => new Set([...ids, ...unseen.map(reply => reply.idMessage)]));
        // The server keeps one read time per issue; moving it keeps these replies read on reload.
        this.messageApi.markRead$(this.idIssue(), MessageRecipientType.issue).subscribe();
    }

    private postComment(
        text: string,
        anchor?: MessageAnchorReq,
        onPosted?: (message: Message) => void
    ): void {
        this.messageApi
            .insert$(this.idIssue(), MessageRecipientType.issue, text, anchor)
            .subscribe(msg => {
                msg.isRead = true;
                if (!this.messagesById().has(msg.idMessage)) {
                    const item: CommentTimelineItem = {
                        type: 'comment',
                        date: new Date(msg.createdAt),
                        data: msg
                    };
                    this.liveItems.update(items => [...items, item]);
                }
                onPosted?.(msg);
            });
    }

    public onEditRequest(message: Message): void {
        this.idMessageEdit.set(message.idMessage);
    }

    public onEditCancel(): void {
        this.idMessageEdit.set(null);
    }

    public onEditSave(message: Message, newText: string): void {
        this.messageApi.update$(message.idMessage, newText).subscribe(updated => {
            this.applyUpdate(updated);
            this.idMessageEdit.set(null);
        });
    }

    /** Reloads messages when the edited message has threads so server-resolved positions update. */
    private applyUpdate(updated: Message): void {
        if (this.threadsByParent().has(updated.idMessage)) {
            this.reloadMessages();
            return;
        }
        this.updateComment(updated);
    }

    private reloadMessages(): void {
        this.messageApi
            .load$(this.idIssue(), MessageRecipientType.issue)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(messages => {
                // The server already counts this session as read; a loaded message keeps the
                // flag it was shown with, so an unopened thread stays new.
                const readById = new Map(
                    this.commentMessages().map(message => [message.idMessage, message.isRead])
                );
                const comments: TimelineItem[] = messages.map(message => ({
                    type: 'comment' as const,
                    date: new Date(message.createdAt),
                    data: { ...message, isRead: readById.get(message.idMessage) ?? message.isRead }
                }));
                this.liveItems.update(items => items.filter(item => item.type !== 'comment'));
                this.allItems.update(items =>
                    [...items.filter(item => item.type !== 'comment'), ...comments].sort(
                        (a, b) => a.date.getTime() - b.date.getTime()
                    )
                );
            });
    }

    public getDateLabel(date: Date): string {
        if (isToday(date)) return this.i18n.instant('DATE.TODAY');
        if (isYesterday(date)) return this.i18n.instant('DATE.YESTERDAY');
        return date.getFullYear() === new Date().getFullYear()
            ? format(date, 'MMM d')
            : format(date, 'MMM d, yyyy');
    }

    public getUserForTrack(track: Track): TrackAuthor | undefined {
        return this.usersMap().get(track.idUser) ?? track.author ?? undefined;
    }

    public proposalAuthor(proposal: WikiProposal): User | undefined {
        if (proposal.createBy == null) return undefined;
        return this.usersMap().get(proposal.createBy);
    }

    private scrollToBottom(): void {
        setTimeout(() => {
            const el = this.scrollContainer()?.nativeElement;
            if (el) el.scrollTop = el.scrollHeight;
        }, 0);
    }

    private updateComment(updated: Message): void {
        const applyUpdate = (items: TimelineItem[]): TimelineItem[] =>
            items.map(item =>
                item.type === 'comment' && item.data.idMessage === updated.idMessage
                    ? {
                          ...item,
                          data: {
                              ...item.data,
                              message: updated.message,
                              updatedAt: updated.updatedAt
                          }
                      }
                    : item
            );
        this.allItems.update(applyUpdate);
        this.liveItems.update(applyUpdate);
    }

    private mergeItems(
        messages: Message[],
        tracks: Track[],
        history: IssueHistory[]
    ): TimelineItem[] {
        const commentItems: TimelineItem[] = messages.map(msg => ({
            type: 'comment' as const,
            date: new Date(msg.createdAt),
            data: msg
        }));

        return [...commentItems, ...this.toTimeItems(tracks), ...this.toHistoryItems(history)].sort(
            (a, b) => a.date.getTime() - b.date.getTime()
        );
    }

    private replaceHistoryItems(history: IssueHistory[]): void {
        this.allItems.update(items =>
            [
                ...items.filter(item => item.type !== 'history'),
                ...this.toHistoryItems(history)
            ].sort((a, b) => a.date.getTime() - b.date.getTime())
        );
    }

    private toHistoryItems(history: IssueHistory[]): TimelineItem[] {
        return HistoryGroupConverter.toGroups(history).map(group => ({
            type: 'history' as const,
            date: group.date,
            data: group
        }));
    }

    private setHistoryUsers(history: IssueHistoryRes): void {
        this.historyUsersMap.set(new Map(history.users.map(user => [user.idUser, user])));
    }

    public getUserForHistory(idUser: number | null): IssueHistoryUser | undefined {
        if (idUser == null) return undefined;
        return this.historyUsersMap().get(idUser);
    }

    private replaceTimeItems(tracks: Track[]): void {
        this.liveItems.update(items => items.filter(item => item.type !== 'time'));
        this.allItems.update(items =>
            [...items.filter(item => item.type !== 'time'), ...this.toTimeItems(tracks)].sort(
                (a, b) => a.date.getTime() - b.date.getTime()
            )
        );
    }

    private toTimeItems(tracks: Track[]): TimelineItem[] {
        return tracks
            .filter((t): t is Track & { endAt: Date } => (t.tracked ?? 0) > 0 && !!t.endAt)
            .map(t => ({
                type: 'time' as const,
                date: new Date(t.endAt),
                data: t
            }));
    }
}
