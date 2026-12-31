import { Subject } from 'rxjs';
import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { AgentConversationAuthor } from 'src/app/agent-dialogue/constants/agent-conversation-author.enum';
import { AgentConversationMessageKind } from 'src/app/agent-dialogue/constants/agent-conversation-message-kind.enum';
import {
    AgentConversation,
    AgentConversationDetail,
    AgentConversationMessage,
    AgentConversationState,
    AgentStatus
} from 'src/app/agent-dialogue/model/agent-conversation.model';
import { Fixtures } from './fixtures';

const IDLE: AgentStatus = {
    state: AgentState.Idle,
    idIssuePublic: null,
    idProject: null,
    stage: null,
    queuePosition: null,
    idTask: null
};

/** Conversation 4 of user 1 with agent 9 and its notices. */
export abstract class DialogueFixture {
    public static readonly IDLE = IDLE;
    public static readonly QUEUED: AgentStatus = {
        ...IDLE,
        state: AgentState.Queued,
        queuePosition: 1
    };

    public static working(idTask: number | null = 9, stage = 'chat'): AgentStatus {
        return { ...IDLE, state: AgentState.Working, stage, idTask };
    }

    public static conversation(over: Partial<AgentConversation> = {}): AgentConversation {
        return {
            idConversation: 4,
            idUser: 1,
            idUserAgent: 9,
            idProject: 7,
            idReport: null,
            idsProjectContext: [],
            idRun: 30,
            title: 'Why?',
            headCommit: null,
            isLocked: true,
            taskDraftRequest: null,
            isDraftSettled: false,
            readAt: null,
            pinnedAt: null,
            model: null,
            effort: null,
            lastAgentMessageAt: null,
            createdAt: '2026-11-16T09:00:00Z',
            updatedAt: '2026-11-16T09:00:00Z',
            ...over
        };
    }

    public static detail(
        over: Partial<AgentConversation> = {},
        agentStatus: AgentStatus = IDLE
    ): AgentConversationDetail {
        return {
            conversation: this.conversation(over),
            projects: [],
            agent: Fixtures.agent({ idUser: 9 }),
            agentStatus,
            agentModels: { models: [], modelDefault: null, ...Fixtures.agentChatEfforts() },
            stats: null
        };
    }

    public static message(over: Partial<AgentConversationMessage> = {}): AgentConversationMessage {
        return {
            idMessage: 10,
            idConversation: 4,
            author: AgentConversationAuthor.User,
            kind: AgentConversationMessageKind.Text,
            body: 'Where?',
            idUser: 1,
            idTask: null,
            hasThinking: false,
            createdAt: '2026-11-16T09:00:00Z',
            ...over
        };
    }

    public static state(over: Partial<AgentConversationState> = {}): AgentConversationState {
        return {
            idReport: null,
            idRun: 30,
            agentStatus: IDLE,
            stats: null,
            taskDraftRequest: null,
            isDraftSettled: false,
            ...over
        };
    }

    /** The streams of `NoticeService` a dialogue listens to. */
    public static notices(): Record<
        | 'agentConversation$'
        | 'agentConversationTurn$'
        | 'agentConversationState$'
        | 'agentStats$'
        | 'agentThinking$'
        | 'opened$',
        Subject<unknown>
    > {
        return {
            agentConversation$: new Subject(),
            agentConversationTurn$: new Subject(),
            agentConversationState$: new Subject(),
            agentStats$: new Subject(),
            agentThinking$: new Subject(),
            opened$: new Subject()
        };
    }
}
