import { Injectable, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AgentConversationUnreadStore } from 'src/app/agent-chat/store/agent-conversation-unread.store';
import { MessageFormatter } from 'src/app/message/formatter/message.formatter';
import { Message } from 'src/app/message/model/message.model';
import { MessageUnreadStore } from 'src/app/message/store/message-unread.store';

/** Unread counts as the navigation shows them; empty when there is nothing unread. */
@Injectable({ providedIn: 'root' })
export class UnreadBadgeStore {
    private readonly messageUnread = inject(MessageUnreadStore);
    private readonly agentChatUnread = inject(AgentConversationUnreadStore);

    private readonly unreadMessages = toSignal(this.messageUnread.unread$, {
        initialValue: new Map<string, Message[]>()
    });

    /** Unread messages over all chats. */
    public readonly messages = computed(() => {
        let count = 0;
        this.unreadMessages().forEach(messages => (count += messages.length));
        return MessageFormatter.formatUnreadBadgeText(count) ?? '';
    });

    /** Conversations with an agent reply not read yet. */
    public readonly agentChat = computed(
        () => MessageFormatter.formatUnreadBadgeText(this.agentChatUnread.count()) ?? ''
    );
}
