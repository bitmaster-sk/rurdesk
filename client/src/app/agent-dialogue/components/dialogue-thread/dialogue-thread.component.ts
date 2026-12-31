import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    OnDestroy,
    TemplateRef,
    effect,
    inject,
    input,
    output,
    untracked,
    viewChild
} from '@angular/core';
import { MessageEditorComponent } from 'src/app/message/components/message-editor/message-editor.component';
import { AgentConversationAuthor } from '../../constants/agent-conversation-author.enum';
import { AgentConversationMessageKind } from '../../constants/agent-conversation-message-kind.enum';
import { AgentChatEntry } from '../../entity/agent-chat-entry.entity';
import { AgentDialogueStore } from '../../store/agent-dialogue.store';

const CONTINUATION_MS = 5 * 60 * 1000;

/**
 * The messages of the dialogue in the host's `AgentDialogueStore`, with the agent's live thinking
 * and the composer. `[threadNotice]` goes above the composer.
 */
@Component({
    selector: 'app-dialogue-thread',
    templateUrl: './dialogue-thread.component.html',
    styleUrls: ['./dialogue-thread.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class DialogueThreadComponent implements OnDestroy {
    public readonly isComposerShown = input(true);
    /** Keeps the composer with its text, but nothing can be written or sent. */
    public readonly isComposerDisabled = input(false);
    public readonly isRetryDisabled = input(false);
    /** Translation key shown before the first message. */
    public readonly emptyKey = input('AGENT_CHAT.EMPTY_CONVERSATION');
    /** Shows the body of a task draft. */
    public readonly taskDraft = input<TemplateRef<{ $implicit: string }> | null>(null);
    /** The action beside a text answer of the agent. */
    public readonly answerAction = input<TemplateRef<{ $implicit: AgentChatEntry }> | null>(null);

    public readonly send = output<string>();
    public readonly retry = output<void>();

    protected readonly store = inject(AgentDialogueStore);

    private readonly msgList = viewChild<ElementRef<HTMLElement>>('msgList');
    private readonly composer = viewChild<MessageEditorComponent>('composer');

    protected readonly AgentConversationMessageKind = AgentConversationMessageKind;

    public constructor() {
        effect(() => {
            if (this.store.entries().length > 0 || this.store.isAnswering()) {
                this.scrollToBottom();
            }
        });
        // Runs before the effect below, so a new composer gets the kept text before its empty one is kept.
        effect(() => {
            const composer = this.composer();
            const text = this.store.composerText();
            if (composer && untracked(composer.currentText) !== text) {
                composer.writeValue(text);
            }
        });
        effect(() => {
            const composer = this.composer();
            if (composer) {
                this.store.keepComposerText(composer.currentText());
            }
        });
    }

    public ngOnDestroy(): void {
        // Nothing collects the stream while the thread is closed.
        this.store.dropLiveThinking();
    }

    protected answerActionOf(
        entry: AgentChatEntry
    ): TemplateRef<{ $implicit: AgentChatEntry }> | null {
        return entry.author === AgentConversationAuthor.Agent &&
            entry.kind === AgentConversationMessageKind.Text
            ? this.answerAction()
            : null;
    }

    protected isContinuation(index: number): boolean {
        const entries = this.store.entries();
        const current = entries[index].message;
        const previous = index > 0 ? entries[index - 1].message : null;
        if (!current || !previous) {
            return false;
        }
        return (
            previous.creator.idUser === current.creator.idUser &&
            current.createdAt.getTime() - previous.createdAt.getTime() < CONTINUATION_MS
        );
    }

    private scrollToBottom(): void {
        setTimeout(() => {
            const element = this.msgList()?.nativeElement;
            if (element) {
                element.scrollTop = element.scrollHeight;
            }
        }, 0);
    }
}
