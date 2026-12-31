import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subject } from 'rxjs';
import { finalize, switchMap, tap } from 'rxjs/operators';
import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { AgentThinkingEvent, AgentThinkingNotice } from 'src/app/agent/model/agent-thinking.model';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { ApiError } from 'src/app/shared/model/api-error.model';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { AgentConversationApi } from '../api/agent-conversation.api.service';
import { AgentConversationAuthor } from '../constants/agent-conversation-author.enum';
import { AgentConversationMessageKind } from '../constants/agent-conversation-message-kind.enum';
import { StoredThinkingStatus } from '../constants/stored-thinking-status.enum';
import { AgentChatEntry } from '../entity/agent-chat-entry.entity';
import { AgentChatStatusConverter } from '../entity/agent-chat-status.converter';
import { AgentConversationMessageConverter } from '../entity/agent-conversation-message.converter';
import { LiveThinking } from '../entity/live-thinking.entity';
import {
    AgentConversationDetail,
    AgentConversationMessage,
    AgentConversationTurnNotice
} from '../model/agent-conversation.model';

const NOT_ANSWERING = 'AGENT_CONVERSATION_NOT_ANSWERING';

/** One open dialogue with an agent. Provide it on the component that shows the dialogue. */
@Injectable()
export class AgentDialogueStore {
    private readonly api = inject(AgentConversationApi);
    private readonly sNotice = inject(NoticeService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly owner = inject(AuthStore).getUser();

    private readonly _idConversation = signal<number | null>(null);
    public readonly idConversation = this._idConversation.asReadonly();

    private readonly _detail = signal<AgentConversationDetail | null>(null);
    public readonly detail = this._detail.asReadonly();

    /** Translation key of the last refused send, retry or stop. */
    private readonly _sendError = signal<string | null>(null);
    public readonly sendError = this._sendError.asReadonly();

    /** The stop request of the running turn is on its way. */
    private readonly _isStopping = signal(false);
    public readonly isStopping = this._isStopping.asReadonly();

    private readonly openedSubject = new Subject<AgentConversationDetail>();
    /** The detail of a conversation loaded for the first time after `open`. */
    public readonly opened$: Observable<AgentConversationDetail> =
        this.openedSubject.asObservable();

    private readonly messageSubject = new Subject<AgentConversationMessage>();
    /** A notice brought a message of the open conversation. */
    public readonly message$: Observable<AgentConversationMessage> =
        this.messageSubject.asObservable();

    private readonly sentSubject = new Subject<void>();
    /** The server stored a message of the owner. */
    public readonly sent$: Observable<void> = this.sentSubject.asObservable();

    private readonly refusedSubject = new Subject<string>();
    /** The text of a message the server refused. */
    public readonly refused$: Observable<string> = this.refusedSubject.asObservable();

    private readonly messages = signal<AgentConversationMessage[]>([]);
    // The task of the running turn as the first thinking notice named it, before
    // the status has caught up.
    private readonly idTaskStreaming = signal<number | null>(null);
    private readonly isRetrying = signal(false);
    // Ids whose DELETE was sent and not refused; notices about them are dropped.
    private readonly deletedIds = new Set<number>();
    // The thinking of each turn, as it streamed while the agent answered or as fetched on first open.
    private readonly thinkingByTask = signal<ReadonlyMap<number, AgentThinkingEvent[]>>(new Map());
    private readonly idsThinkingOpen = signal<ReadonlySet<number>>(new Set());
    // Turns whose stored thinking is loading, or came back empty or failed; neither is kept, so the
    // next open asks again.
    private readonly thinkingStatusByTask = signal<
        ReadonlyMap<number, Exclude<StoredThinkingStatus, StoredThinkingStatus.Ready>>
    >(new Map());

    private pendingSeq = 0;
    private isStatusReloading = false;

    public readonly entries = computed<AgentChatEntry[]>(() => {
        const detail = this.detail();
        return detail
            ? AgentConversationMessageConverter.toEntries(this.messages(), this.owner, detail.agent)
            : [];
    });

    /** The agent works on a turn of this conversation. */
    public readonly isAnswering = computed(() => {
        const status = this.detail()?.agentStatus;
        return !!status && AgentChatStatusConverter.isAnswering(status);
    });

    /** The running turn's task, so the live block replays it from the first batch. */
    public readonly idTaskLive = computed(
        () => this.detail()?.agentStatus.idTask ?? this.idTaskStreaming()
    );

    public readonly isTurnUnderway = computed(
        () => this.detail()?.agentStatus.state === AgentState.Queued || this.isAnswering()
    );

    /** Only the newest line can be retried, and only while no turn is under way. */
    public readonly idMessageRetryable = computed<number | null>(() => {
        const last = this.entries().at(-1);
        return last?.kind === AgentConversationMessageKind.Error &&
            last.author === AgentConversationAuthor.System &&
            !this.isTurnUnderway() &&
            !this.isRetrying()
            ? last.idMessage
            : null;
    });

    public constructor() {
        this.sNotice.agentConversation$
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(notice => {
                if (notice.action === NoticeAction.Create) {
                    this.onMessage(notice.payload);
                }
            });

        this.sNotice.agentConversationTurn$
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(notice => this.onTurnStarted(notice.payload));

        this.sNotice.agentThinking$
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(notice => this.onThinking(notice.payload as AgentThinkingNotice | null));
    }

    /** Shows the conversation, or none for null. */
    public open(idConversation: number | null): void {
        this._idConversation.set(idConversation);
        this._detail.set(null);
        this.messages.set([]);
        this.idTaskStreaming.set(null);
        this._sendError.set(null);
        this.thinkingByTask.set(new Map());
        this.idsThinkingOpen.set(new Set());
        this.thinkingStatusByTask.set(new Map());
        if (idConversation === null) {
            return;
        }
        this.api.loadOne$(idConversation).subscribe(detail => {
            if (this.idConversation() !== idConversation) {
                return;
            }
            this.applyDetail(detail);
            this.openedSubject.next(detail);
        });
        this.api.loadMessages$(idConversation).subscribe(loaded => {
            if (this.idConversation() !== idConversation) {
                return;
            }
            // Keep what was sent or streamed in while the history loaded.
            const ids = new Set(loaded.map(m => m.idMessage));
            this.messages.update(list => [...loaded, ...list.filter(m => !ids.has(m.idMessage))]);
        });
    }

    /** Loads the detail again, after a change the owner made. */
    public reload(): void {
        const idConversation = this.idConversation();
        if (idConversation === null || this.deletedIds.has(idConversation)) {
            return;
        }
        this.api
            .loadOne$(idConversation)
            .subscribe(detail => this.applyDetailOf(idConversation, detail));
    }

    /** Whether notices about the conversation are dropped, because its delete was sent. */
    public isDeleted(idConversation: number): boolean {
        return this.deletedIds.has(idConversation);
    }

    public setDeleted(idConversation: number, isDeleted: boolean): void {
        if (isDeleted) {
            this.deletedIds.add(idConversation);
        } else {
            this.deletedIds.delete(idConversation);
        }
    }

    /**
     * The message shows at once; the server copy replaces it, or a refusal removes it and gives the
     * text back through `refused$`.
     */
    public send(text: string): void {
        const idConversation = this.idConversation();
        if (idConversation === null) {
            return;
        }
        this._sendError.set(null);
        const pending: AgentConversationMessage = {
            idMessage: -++this.pendingSeq,
            idConversation,
            author: AgentConversationAuthor.User,
            kind: AgentConversationMessageKind.Text,
            body: text,
            idUser: this.owner.idUser,
            idTask: null,
            hasThinking: false,
            createdAt: new Date().toISOString()
        };
        this.messages.update(list => [...list, pending]);
        this.api.insertMessage$(idConversation, text).subscribe({
            next: saved => {
                this.upsertMessage(saved);
                this.reload();
                this.sentSubject.next();
            },
            error: (err: unknown) => {
                this.messages.update(list => list.filter(m => m.idMessage !== pending.idMessage));
                if (this.idConversation() === idConversation) {
                    this._sendError.set(ApiError.translateKeyOf(err) ?? 'error.internal');
                    this.refusedSubject.next(text);
                }
            }
        });
    }

    /** Hidden until the status shows the queued turn, so a second click cannot be refused as a conflict. */
    public retry(): void {
        const idConversation = this.idConversation();
        if (idConversation === null || this.isRetrying()) {
            return;
        }
        this._sendError.set(null);
        this.isRetrying.set(true);
        this.api
            .retry$(idConversation)
            .pipe(
                switchMap(() => this.api.loadOne$(idConversation)),
                finalize(() => this.isRetrying.set(false))
            )
            .subscribe({
                next: detail => this.applyDetailOf(idConversation, detail),
                error: (err: unknown) =>
                    this._sendError.set(ApiError.translateKeyOf(err) ?? 'error.internal')
            });
    }

    /** Stops the running turn. A stop that comes too late, after the turn ended, only reloads the detail. */
    public stop(): void {
        const idConversation = this.idConversation();
        const idTask = this.idTaskLive();
        if (idConversation === null || idTask === null || this.isStopping()) {
            return;
        }
        this._sendError.set(null);
        this._isStopping.set(true);
        this.api
            .stop$(idConversation, idTask)
            .pipe(finalize(() => this._isStopping.set(false)))
            .subscribe({
                next: () => this.reload(),
                error: (err: unknown) => {
                    if (ApiError.bodyOf(err)?.code === NOT_ANSWERING) {
                        this.reload();
                    } else if (this.idConversation() === idConversation) {
                        this._sendError.set(ApiError.translateKeyOf(err) ?? 'error.internal');
                    }
                }
            });
    }

    /** Asks for a draft of a task about the answer; emits once the draft turn is queued. */
    public requestTaskDraft$(idConversation: number, idMessage: number): Observable<unknown> {
        return this.api.insertTaskDraft$(idConversation, idMessage).pipe(
            switchMap(() => this.api.loadOne$(idConversation)),
            tap(detail => this.applyDetailOf(idConversation, detail))
        );
    }

    // A turn has thinking when the server says so or when it streamed some into this page.
    public hasThinking(entry: AgentChatEntry): boolean {
        return (
            entry.idTask !== null &&
            (entry.hasThinking || (this.thinkingByTask().get(entry.idTask)?.length ?? 0) > 0)
        );
    }

    // A turn that ended in a system line instead of an answer keeps its thinking there.
    public hasSystemThinking(entry: AgentChatEntry): boolean {
        return (
            (entry.kind === AgentConversationMessageKind.Error ||
                entry.kind === AgentConversationMessageKind.Cancelled) &&
            this.hasThinking(entry)
        );
    }

    public isThinkingOpen(entry: AgentChatEntry): boolean {
        return this.idsThinkingOpen().has(entry.idMessage);
    }

    public thinkingOf(entry: AgentChatEntry): AgentThinkingEvent[] {
        return entry.idTask === null ? [] : (this.thinkingByTask().get(entry.idTask) ?? []);
    }

    public thinkingStatusOf(entry: AgentChatEntry): StoredThinkingStatus {
        if (entry.idTask === null || this.thinkingByTask().has(entry.idTask)) {
            return StoredThinkingStatus.Ready;
        }
        return this.thinkingStatusByTask().get(entry.idTask) ?? StoredThinkingStatus.Loading;
    }

    public toggleThinking(entry: AgentChatEntry): void {
        const willOpen = !this.isThinkingOpen(entry);
        this.idsThinkingOpen.update(ids => {
            const next = new Set(ids);
            if (willOpen) {
                next.add(entry.idMessage);
            } else {
                next.delete(entry.idMessage);
            }
            return next;
        });
        if (willOpen && entry.idTask !== null) {
            this.loadThinking(entry.idTask);
        }
    }

    // A turn that lost some of its stream is fetched whole when its reply is opened.
    public keepThinking(live: LiveThinking): void {
        this.thinkingByTask.update(byTask => {
            const next = new Map(byTask);
            if (live.hasGap) {
                next.delete(live.idTask);
            } else {
                next.set(live.idTask, live.events);
            }
            return next;
        });
    }

    private onMessage(message: AgentConversationMessage): void {
        if (
            message.idConversation !== this.idConversation() ||
            this.deletedIds.has(message.idConversation)
        ) {
            return;
        }
        this.upsertMessage(message);
        this.messageSubject.next(message);
        if (message.author !== AgentConversationAuthor.User) {
            this.reload();
        }
    }

    private onTurnStarted(notice: AgentConversationTurnNotice): void {
        if (
            notice.idConversation !== this.idConversation() ||
            this.deletedIds.has(notice.idConversation)
        ) {
            return;
        }
        this.idTaskStreaming.set(notice.idTask);
        this.reload();
    }

    // The first thinking of a turn also names its task, in case it comes before the turn notice.
    private onThinking(notice: AgentThinkingNotice | null): void {
        const idConversation = this.idConversation();
        if (
            !notice ||
            idConversation === null ||
            notice.idConversation !== idConversation ||
            this.deletedIds.has(idConversation)
        ) {
            return;
        }
        this.idTaskStreaming.set(notice.idTask);
        if (this.isAnswering() || this.isStatusReloading) {
            return;
        }
        this.isStatusReloading = true;
        this.api
            .loadOne$(idConversation)
            .pipe(finalize(() => (this.isStatusReloading = false)))
            .subscribe(detail => {
                if (this.idConversation() === idConversation) {
                    this.applyDetail(detail);
                }
            });
    }

    // Kept once fetched with events.
    private loadThinking(idTask: number): void {
        const idConversation = this.idConversation();
        if (
            idConversation === null ||
            this.thinkingByTask().has(idTask) ||
            this.thinkingStatusByTask().get(idTask) === StoredThinkingStatus.Loading
        ) {
            return;
        }
        this.setThinkingStatus(idTask, StoredThinkingStatus.Loading);
        this.api.loadThinking$(idConversation, idTask).subscribe({
            next: res => {
                if (this.idConversation() !== idConversation) {
                    return;
                }
                if (res.events.length === 0) {
                    this.setThinkingStatus(idTask, StoredThinkingStatus.Empty);
                    return;
                }
                this.thinkingByTask.update(byTask => new Map(byTask).set(idTask, res.events));
                this.setThinkingStatus(idTask, null);
            },
            error: () => {
                if (this.idConversation() === idConversation) {
                    this.setThinkingStatus(idTask, StoredThinkingStatus.Failed);
                }
            }
        });
    }

    private setThinkingStatus(
        idTask: number,
        status: Exclude<StoredThinkingStatus, StoredThinkingStatus.Ready> | null
    ): void {
        this.thinkingStatusByTask.update(byTask => {
            const next = new Map(byTask);
            if (status === null) {
                next.delete(idTask);
            } else {
                next.set(idTask, status);
            }
            return next;
        });
    }

    // A detail that comes back after the owner opened another conversation is dropped.
    private applyDetailOf(idConversation: number, detail: AgentConversationDetail): void {
        if (this.idConversation() === idConversation) {
            this.applyDetail(detail);
        }
    }

    private applyDetail(detail: AgentConversationDetail): void {
        this._detail.set(detail);
        if (!this.isAnswering()) {
            this.idTaskStreaming.set(null);
        }
    }

    // A stored copy of the owner's message replaces the first pending one with the same text, whether
    // it comes back as the response or as a notice; the second of the two finds it stored already.
    private upsertMessage(message: AgentConversationMessage): void {
        this.messages.update(list => {
            if (list.some(m => m.idMessage === message.idMessage)) {
                return list;
            }
            const index =
                message.author === AgentConversationAuthor.User
                    ? list.findIndex(m => m.idMessage < 0 && m.body === message.body)
                    : -1;
            const kept = index >= 0 ? list.filter((_, i) => i !== index) : list;
            return [...kept, message];
        });
    }
}
