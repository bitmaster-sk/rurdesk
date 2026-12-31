import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs/operators';
import { AgentConversationApi } from 'src/app/agent-dialogue/api/agent-conversation.api.service';
import { AgentConversationAuthor } from 'src/app/agent-dialogue/constants/agent-conversation-author.enum';
import {
    AgentConversationMessage,
    AgentConversationReportContent,
    CreateAgentConversationReq
} from 'src/app/agent-dialogue/model/agent-conversation.model';
import { AgentDialogueStore } from 'src/app/agent-dialogue/store/agent-dialogue.store';
import { ApiError } from 'src/app/shared/model/api-error.model';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { ReportDefinitionConverter } from '../converter/report-definition.converter';
import { ReportDefinition } from '../model/report.model';
import { ReportAccessService } from '../service/report-access.service';
import { ReportStore } from './report.store';

/** The report content the dialogue holds: the last draft, or else what the user sent last. */
interface DialogueContent {
    idMessage: number;
    definition: ReportDefinition;
    isDraft: boolean;
    /** The user's message the content belongs to. */
    idAsked: number | null;
    reportUpdateAt: string | null;
}

/** An unfinished content of the dialogue that is not in the editor of this tab. */
export interface ReportDraftOffer {
    /** The report was changed after the content was made. */
    isReportChanged: boolean;
}

/**
 * Connects the open report with the dialogue the user has about it. A tab that sent the last
 * message works with its content: a turn locks the editor and the draft goes straight into it.
 * Any other tab gets the content as an offer.
 */
@Injectable()
export class ReportAgentStore {
    private readonly api = inject(AgentConversationApi);
    private readonly access = inject(ReportAccessService);
    private readonly report = inject(ReportStore);
    public readonly dialogue = inject(AgentDialogueStore);

    /** The panel with the dialogue is open. */
    public readonly isOpen = signal(false);
    /** A dialog of the report is open, so its content is not final. */
    public readonly isDialogOpen = signal(false);

    private readonly _isStarting = signal(false);
    /** The dialogue is being created or deleted. */
    public readonly isStarting = this._isStarting.asReadonly();
    private readonly _hasLoadFailed = signal(false);
    public readonly hasLoadFailed = computed(
        () => this._hasLoadFailed() || this.dialogue.hasLoadFailed()
    );
    private readonly isKnown = signal(false);
    /** The user has no dialogue about the report. */
    public readonly isWithoutDialogue = computed(
        () => this.isKnown() && this.dialogue.idConversation() === null
    );

    private readonly idReport = computed(() => {
        const report = this.report.report();
        return report && this.access.canManage(report) ? report.idReport : null;
    });

    /** The last message of the user. */
    private readonly asked = computed(
        () =>
            this.dialogue
                .messages()
                .filter(({ author }) => author === AgentConversationAuthor.User)
                .at(-1) ?? null
    );

    private readonly content = computed<DialogueContent | null>(() => {
        const messages = this.dialogue.messages();
        const asked = this.asked();
        const answers = asked ? messages.slice(messages.indexOf(asked) + 1) : messages;
        const draft = answers.filter(({ definition }) => !!definition).at(-1);
        const source = draft ?? asked;
        return source?.definition
            ? {
                  idMessage: source.idMessage,
                  definition: source.definition,
                  isDraft: draft !== undefined,
                  idAsked: asked?.idMessage ?? null,
                  reportUpdateAt: asked?.reportUpdateAt ?? null
              }
            : null;
    });

    /** The report was saved after the content was made from it. */
    private readonly isReportChanged = computed(() => {
        const updateAt = this.report.report()?.updateAt;
        const reportUpdateAt = this.content()?.reportUpdateAt;
        return (
            !!updateAt &&
            !!reportUpdateAt &&
            new Date(updateAt).getTime() > new Date(reportUpdateAt).getTime()
        );
    });

    // The user's messages whose content is in the editor of this tab.
    private readonly idsHeld = signal<ReadonlySet<number>>(new Set());
    private readonly isHolder = computed(() => {
        const asked = this.asked();
        return this.dialogue.isSending() || (asked !== null && this.idsHeld().has(asked.idMessage));
    });

    public readonly offer = computed<ReportDraftOffer | null>(() => {
        const content = this.content();
        const report = this.report.report();
        const detail = this.dialogue.detail();
        if (
            !content ||
            !report ||
            !this.dialogue.isLoaded() ||
            detail?.conversation.isDraftSettled ||
            this.dialogue.isBusy() ||
            this.isHolder() ||
            ReportDefinitionConverter.isSame(content.definition, report.definition)
        ) {
            return null;
        }
        return { isReportChanged: this.isReportChanged() };
    });

    public readonly canSend = computed(
        () =>
            this.dialogue.isLoaded() &&
            !this.dialogue.isBusy() &&
            this.offer() === null &&
            !this.isDialogOpen() &&
            !this.report.isSaving()
    );

    /** The page was opened just now, so a running turn is taken over. */
    private isReturning = false;
    private idDraftTaken: number | null = null;
    /** The content of the last message or Retry of this tab. */
    private sent: ReportDefinition | null = null;

    public constructor() {
        const sNotice = inject(NoticeService);
        effect(() => {
            const idReport = this.idReport();
            untracked(() => this.onReport(idReport));
        });
        effect(() => {
            if (this.dialogue.isLoaded()) {
                untracked(() => this.onLoaded());
            }
        });
        effect(() => {
            const isLocked = this.isHolder() && this.dialogue.isBusy();
            untracked(() => this.report.setLocked(isLocked));
        });
        effect(() => {
            const content = this.content();
            if (content?.isDraft && this.isHolder() && !this.dialogue.isBusy()) {
                untracked(() => this.onDraft(content));
            }
        });

        this.dialogue.sent$
            .pipe(takeUntilDestroyed())
            .subscribe(({ idMessage }) => this.hold(idMessage));
        this.dialogue.replaced$
            .pipe(takeUntilDestroyed())
            .subscribe(message => this.onReplaced(message));

        // The first message of a dialogue started in another tab, or while the connection was lost.
        sNotice.agentConversation$.pipe(takeUntilDestroyed()).subscribe(({ action, payload }) => {
            // A notice without the state does not say which report it belongs to.
            const isOther = !!payload.idReport && payload.idReport !== this.idReport();
            if (action === NoticeAction.Create && payload.definition && !isOther) {
                this.loadMissing();
            }
        });
        sNotice.opened$.pipe(takeUntilDestroyed()).subscribe(() => this.loadMissing());
    }

    public load(): void {
        const idReport = this.idReport();
        if (idReport === null) {
            return;
        }
        if (this.dialogue.hasLoadFailed()) {
            this.isKnown.set(false);
            this.dialogue.open(null);
        }
        this._hasLoadFailed.set(false);
        this.api.loadByReport$(idReport).subscribe({
            next: conversation => {
                if (this.idReport() !== idReport || this.dialogue.idConversation() !== null) {
                    return;
                }
                this.isKnown.set(true);
                if (conversation) {
                    this.dialogue.open(conversation.idConversation);
                } else {
                    this.isReturning = false;
                }
            },
            error: () => {
                if (this.idReport() === idReport) {
                    this.isReturning = false;
                    this._hasLoadFailed.set(true);
                }
            }
        });
    }

    public start(choice: CreateAgentConversationReq): void {
        const idReport = this.idReport();
        if (idReport === null || this._isStarting()) {
            return;
        }
        this._isStarting.set(true);
        this.api
            .insert$({ ...choice, idReport })
            .pipe(finalize(() => this._isStarting.set(false)))
            .subscribe({
                next: ({ idConversation }) => {
                    if (this.idReport() === idReport) {
                        this.dialogue.open(idConversation);
                    }
                },
                error: (error: unknown) => {
                    if (ApiError.bodyOf(error)?.code === 'AGENT_CONVERSATION_REPORT_EXISTS') {
                        this.load();
                    }
                }
            });
    }

    /** Deletes the dialogue; the editor keeps its content. */
    public startOver(): void {
        const idConversation = this.dialogue.idConversation();
        if (idConversation === null || this._isStarting()) {
            return;
        }
        this._isStarting.set(true);
        this.api
            .delete$(idConversation)
            .pipe(finalize(() => this._isStarting.set(false)))
            .subscribe({
                next: () => {
                    if (this.dialogue.idConversation() === idConversation) {
                        this.dialogue.open(null);
                    }
                },
                error: () => {}
            });
    }

    public send(text: string): void {
        const content = this.toSend();
        if (content) {
            this.dialogue.send(text, content);
        }
    }

    public retry(): void {
        const content = this.toSend();
        const asked = this.asked();
        if (content && asked) {
            this.hold(asked.idMessage);
            this.dialogue.retry(content);
        }
    }

    public undo(): void {
        this.report.undoDraft();
        this.settle();
    }

    public useOffer(): void {
        const content = this.content();
        if (!content || !this.offer() || this.report.isSaving()) {
            return;
        }
        this.idDraftTaken = content.isDraft ? content.idMessage : null;
        this.report.takeContent(content.definition, true);
        if (content.idAsked !== null) {
            this.hold(content.idAsked);
        }
    }

    public discardOffer(): void {
        if (this.offer()) {
            this.dialogue.settleDraft();
        }
    }

    /** The user saved or dropped the content of the dialogue this tab works with. */
    public settle(): void {
        if (this.isHolder() && !this.dialogue.isBusy()) {
            this.dialogue.settleDraft();
        }
    }

    private onReport(idReport: number | null): void {
        this.isKnown.set(false);
        this._hasLoadFailed.set(false);
        this.idsHeld.set(new Set());
        this.idDraftTaken = null;
        this.sent = null;
        this.isReturning = idReport !== null;
        this.dialogue.open(null);
        this.load();
    }

    private onLoaded(): void {
        const content = this.content();
        const isTakenOver =
            this.isReturning &&
            this.dialogue.isTurnUnderway() &&
            !this.report.isChanged() &&
            !this.isReportChanged();
        this.isReturning = false;
        if (isTakenOver && content && content.idAsked !== null) {
            this.sent = content.definition;
            this.report.takeContent(content.definition, false);
            this.hold(content.idAsked);
            this.isOpen.set(true);
        }
    }

    private onDraft({ idMessage, definition }: DialogueContent): void {
        if (idMessage !== this.idDraftTaken) {
            this.idDraftTaken = idMessage;
            this.report.takeContent(definition, true);
        }
    }

    // Retry in another tab replaces the content with the one of that tab.
    private onReplaced({ idMessage, definition }: AgentConversationMessage): void {
        const isOwn =
            !!definition &&
            this.sent !== null &&
            ReportDefinitionConverter.isSame(definition, this.sent);
        if (!isOwn) {
            this.idsHeld.update(ids => new Set([...ids].filter(id => id !== idMessage)));
        }
    }

    private loadMissing(): void {
        if (this.isWithoutDialogue() || this._hasLoadFailed()) {
            this.load();
        }
    }

    private toSend(): AgentConversationReportContent | null {
        const report = this.report.report();
        const definition = this.report.definition();
        if (!report || !definition || !this.canSend()) {
            return null;
        }
        this.sent = definition;
        this.report.startEdit();
        return { definition, reportUpdateAt: report.updateAt };
    }

    private hold(idMessage: number): void {
        this.idsHeld.update(ids => new Set([...ids, idMessage]));
    }
}
