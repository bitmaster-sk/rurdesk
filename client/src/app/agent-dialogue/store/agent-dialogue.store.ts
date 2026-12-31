import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Observable, Subject, defer, of } from 'rxjs';
import { catchError, finalize, switchMap, tap } from 'rxjs/operators';
import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { AgentThinkingEvent, AgentThinkingNotice } from 'src/app/agent/model/agent-thinking.model';
import { AgentStatsNotice } from 'src/app/agent/model/agent-run.model';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { HttpErrorResponse } from '@angular/common/http';
import { ApiError } from 'src/app/shared/model/api-error.model';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { Notice } from 'src/app/shared/notice/model/notice.model';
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
    AgentConversationMessageNotice,
    AgentConversationReportContent,
    AgentConversationSettings,
    AgentConversationState,
    AgentConversationStateNotice,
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

    /** A stop request is on its way. */
    private readonly _isStopping = signal(false);
    public readonly isStopping = this._isStopping.asReadonly();

    private readonly openedSubject = new Subject<AgentConversationDetail>();
    /** The detail loaded after `open` or after the connection was restored. */
    public readonly opened$: Observable<AgentConversationDetail> =
        this.openedSubject.asObservable();

    private readonly messageSubject = new Subject<AgentConversationMessage>();
    /** A notice brought a message of the open conversation. */
    public readonly message$: Observable<AgentConversationMessage> =
        this.messageSubject.asObservable();

    private readonly replacedSubject = new Subject<AgentConversationMessage>();
    /** A notice brought new content of a known message. */
    public readonly replaced$: Observable<AgentConversationMessage> =
        this.replacedSubject.asObservable();

    private readonly sentSubject = new Subject<AgentConversationMessage>();
    /** The server stored a message sent from here. */
    public readonly sent$: Observable<AgentConversationMessage> = this.sentSubject.asObservable();

    private readonly _composerText = signal('');
    /** The message being written, or the text of one the server refused. */
    public readonly composerText = this._composerText.asReadonly();

    private readonly _messages = signal<AgentConversationMessage[]>([]);
    public readonly messages = this._messages.asReadonly();
    private readonly hasMessages = signal(false);
    /** The detail and the messages of the open conversation have arrived. */
    public readonly isLoaded = computed(() => this.hasMessages() && this.detail() !== null);

    private readonly isLoadRefused = signal(false);
    /** The detail or the messages could not be loaded and there is nothing to show. */
    public readonly hasLoadFailed = computed(() => this.isLoadRefused() && !this.isLoaded());

    private readonly sendingCount = signal(0);
    /** A message is on its way, or the state it changed is. */
    public readonly isSending = computed(() => this.sendingCount() > 0);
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
    // Grows with every notice, so a detail requested before one is not taken for the current state.
    private stateSeq = 0;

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

    /** The turn of this conversation waits in the queue. */
    public readonly isQueued = computed(
        () => this.detail()?.agentStatus.state === AgentState.Queued
    );

    public readonly isTurnUnderway = computed(() => this.isQueued() || this.isAnswering());

    /** A turn is under way or on its way to the server. */
    public readonly isBusy = computed(
        () => this.isTurnUnderway() || this.isSending() || this.isRetrying()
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
            .subscribe(notice => this.onMessage(notice));

        this.sNotice.agentConversationState$
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(notice => this.onState(notice));

        this.sNotice.agentStats$
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(notice => this.onStats(notice.payload as AgentStatsNotice | null));

        this.sNotice.opened$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            const idConversation = this.idConversation();
            if (idConversation !== null && !this.deletedIds.has(idConversation)) {
                this.load(idConversation);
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
        this._messages.set([]);
        this.hasMessages.set(false);
        this.isLoadRefused.set(false);
        this.idTaskStreaming.set(null);
        this._sendError.set(null);
        this._composerText.set('');
        this.thinkingByTask.set(new Map());
        this.idsThinkingOpen.set(new Set());
        this.thinkingStatusByTask.set(new Map());
        if (idConversation === null) {
            return;
        }
        this.load(idConversation);
    }

    /** Loads the detail again, after a change the owner made. */
    public reload(): void {
        const idConversation = this.idConversation();
        if (idConversation === null || this.deletedIds.has(idConversation)) {
            return;
        }
        this.loadDetail$(idConversation).subscribe(detail =>
            this.applyDetailOf(idConversation, detail)
        );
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

    public keepComposerText(text: string): void {
        this._composerText.set(text);
    }

    /**
     * The message shows at once; the server copy replaces it, or a refusal removes it and gives the
     * text back as `composerText`.
     */
    public send(text: string, content?: AgentConversationReportContent): void {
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
            ...content,
            createdAt: new Date().toISOString()
        };
        this._messages.update(list => [...list, pending]);
        const request$ = content
            ? this.api.insertMessage$(idConversation, text, content)
            : this.api.insertMessage$(idConversation, text);
        this.sendingCount.update(count => count + 1);
        request$
            .pipe(
                switchMap(saved => this.onSent$(saved, pending.idMessage)),
                finalize(() => this.sendingCount.update(count => count - 1))
            )
            .subscribe({
                error: (err: unknown) => {
                    this._messages.update(list =>
                        list.filter(m => m.idMessage !== pending.idMessage)
                    );
                    if (this.idConversation() === idConversation) {
                        this._sendError.set(ApiError.translateKeyOf(err) ?? 'error.internal');
                        this._composerText.set(text);
                    }
                }
            });
    }

    /** Hidden until the status shows the queued turn, so a second click cannot be refused as a conflict. */
    public retry(content?: AgentConversationReportContent): void {
        const idConversation = this.idConversation();
        if (idConversation === null || this.isRetrying()) {
            return;
        }
        this._sendError.set(null);
        this.isRetrying.set(true);
        const request$ = content
            ? this.api.retry$(idConversation, content)
            : this.api.retry$(idConversation);
        request$
            .pipe(
                switchMap(() => this.loadDetail$(idConversation)),
                finalize(() => this.isRetrying.set(false))
            )
            .subscribe({
                next: detail => this.applyDetailOf(idConversation, detail),
                error: (err: unknown) =>
                    this._sendError.set(ApiError.translateKeyOf(err) ?? 'error.internal')
            });
    }

    /** Stops the running or the waiting turn. A stop that comes too late only reloads the detail. */
    public stop(): void {
        const idConversation = this.idConversation();
        const idTask = this.idTaskLive();
        const isQueued = this.isQueued();
        if (idConversation === null || this.isStopping() || (!isQueued && idTask === null)) {
            return;
        }
        this._sendError.set(null);
        this._isStopping.set(true);
        const request$ =
            isQueued || idTask === null
                ? this.api.stopQueued$(idConversation)
                : this.api.stop$(idConversation, idTask);
        request$.pipe(finalize(() => this._isStopping.set(false))).subscribe({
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

    /** The report content of the last turn is used or discarded; shown at once. */
    public settleDraft(): void {
        const idConversation = this.idConversation();
        if (idConversation === null || this.detail()?.conversation.isDraftSettled) {
            return;
        }
        this.setDraftSettled(true);
        this.api.settleDraft$(idConversation).subscribe({
            error: () => {
                if (this.idConversation() === idConversation) {
                    this.setDraftSettled(false);
                }
            }
        });
    }

    /** Stores the model and the effort; the detail then shows what the server has. */
    public updateSettings(settings: AgentConversationSettings): void {
        const idConversation = this.idConversation();
        if (idConversation !== null) {
            this.api.updateSettings$(idConversation, settings).subscribe({
                next: () => this.reload(),
                error: () => this.reload()
            });
        }
    }

    /** Asks for a draft of a task about the answer; emits once the draft turn is queued. */
    public requestTaskDraft$(idConversation: number, idMessage: number): Observable<unknown> {
        return this.api.insertTaskDraft$(idConversation, idMessage).pipe(
            switchMap(() => this.loadDetail$(idConversation)),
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

    /** Forgets the thinking of the running turn, so its reply fetches the whole of it. */
    public dropLiveThinking(): void {
        const idTask = this.idTaskLive();
        if (idTask !== null && this.isAnswering()) {
            this.thinkingByTask.update(byTask => {
                const next = new Map(byTask);
                next.delete(idTask);
                return next;
            });
        }
    }

    private onSent$(saved: AgentConversationMessage, idPending: number): Observable<unknown> {
        const { idConversation } = saved;
        const isOpen = this.isOpen(idConversation);
        if (isOpen) {
            this._messages.update(list => list.filter(m => m.idMessage !== idPending));
            this.addMessage(saved);
        }
        this.sentSubject.next(saved);
        return isOpen
            ? this.loadDetail$(idConversation).pipe(
                  tap(detail => this.applyDetailOf(idConversation, detail)),
                  catchError(() => EMPTY)
              )
            : EMPTY;
    }

    private setDraftSettled(isDraftSettled: boolean): void {
        this._detail.update(
            detail =>
                detail && { ...detail, conversation: { ...detail.conversation, isDraftSettled } }
        );
    }

    private load(idConversation: number): void {
        this.isLoadRefused.set(false);
        this.loadDetail$(idConversation).subscribe({
            next: detail => {
                if (this.idConversation() === idConversation) {
                    this.applyDetail(detail);
                    this.openedSubject.next(detail);
                }
            },
            error: (error: HttpErrorResponse) => {
                if (this.idConversation() !== idConversation) {
                    return;
                }
                if (error.status === 404 && this.detail() !== null) {
                    this.open(null);
                } else {
                    this.isLoadRefused.set(true);
                }
            }
        });
        this.api.loadMessages$(idConversation).subscribe({
            next: loaded => {
                if (this.idConversation() !== idConversation) {
                    return;
                }
                // Keep what was sent or streamed in while the history loaded.
                const ids = new Set(loaded.map(m => m.idMessage));
                this._messages.update(list => [
                    ...loaded,
                    ...list.filter(m => !ids.has(m.idMessage))
                ]);
                this.hasMessages.set(true);
            },
            error: () => {
                if (this.idConversation() === idConversation) {
                    this.isLoadRefused.set(true);
                }
            }
        });
    }

    // Asks again when a notice changed the state while the answer was on its way.
    private loadDetail$(idConversation: number): Observable<AgentConversationDetail> {
        return defer(() => {
            const seq = this.stateSeq;
            return this.api
                .loadOne$(idConversation)
                .pipe(
                    switchMap(detail =>
                        seq === this.stateSeq || this.idConversation() !== idConversation
                            ? of(detail)
                            : this.loadDetail$(idConversation)
                    )
                );
        });
    }

    private isOpen(idConversation: number): boolean {
        return idConversation === this.idConversation() && !this.deletedIds.has(idConversation);
    }

    private onMessage(notice: Notice<AgentConversationMessageNotice>): void {
        const message = notice.payload;
        if (!this.isOpen(message.idConversation)) {
            return;
        }
        if (notice.action === NoticeAction.Update) {
            this._messages.update(list =>
                list.map(m => (m.idMessage === message.idMessage ? message : m))
            );
            this.applyState(message);
            this.replacedSubject.next(message);
        } else if (notice.action === NoticeAction.Create) {
            this.addMessage(message, true);
            this.applyState(message, message);
            this.messageSubject.next(message);
        }
    }

    private onTurnStarted(notice: AgentConversationTurnNotice): void {
        if (this.isOpen(notice.idConversation)) {
            this.idTaskStreaming.set(notice.idTask);
            this.applyState(notice);
        }
    }

    private onState(notice: Notice<AgentConversationStateNotice>): void {
        if (!this.isOpen(notice.payload.idConversation)) {
            return;
        }
        if (notice.action === NoticeAction.Delete) {
            this.open(null);
        } else {
            this.applyState(notice.payload);
        }
    }

    private onStats(notice: AgentStatsNotice | null): void {
        const detail = this.detail();
        if (detail && notice?.stats && detail.conversation.idRun === notice.idRun) {
            this.stateSeq++;
            this._detail.set({ ...detail, stats: notice.stats });
        }
    }

    // The first thinking of a turn also names its task, in case it comes before the turn notice.
    private onThinking(notice: AgentThinkingNotice | null): void {
        if (notice?.idConversation != null && this.isOpen(notice.idConversation)) {
            this.idTaskStreaming.set(notice.idTask);
        }
    }

    // The server sends a notice without the state when it could not load it.
    private applyState(
        state: Partial<AgentConversationState>,
        message?: AgentConversationMessage
    ): void {
        this.stateSeq++;
        if (!state.agentStatus) {
            this.reload();
            return;
        }
        const detail = this.detail();
        if (!detail) {
            return;
        }
        const { idRun, agentStatus, stats, taskDraftRequest, isDraftSettled } =
            state as AgentConversationState;
        this.applyDetail({
            ...detail,
            agentStatus,
            stats,
            conversation: {
                ...detail.conversation,
                idRun,
                taskDraftRequest,
                isDraftSettled,
                updatedAt: message?.createdAt ?? detail.conversation.updatedAt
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

    // A notice does not say which pending message it stored, so it takes the place of the first one with
    // the same text; the response of the server then finds the message stored already.
    private addMessage(message: AgentConversationMessage, isFromNotice = false): void {
        this._messages.update(list => {
            if (list.some(m => m.idMessage === message.idMessage)) {
                return list;
            }
            const index =
                isFromNotice && message.author === AgentConversationAuthor.User
                    ? list.findIndex(m => m.idMessage < 0 && m.body === message.body)
                    : -1;
            const kept = index >= 0 ? list.filter((_, i) => i !== index) : list;
            return [...kept, message];
        });
    }
}
