import { DestroyRef, Injector, runInInjectionContext } from '@angular/core';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentThinkingKind } from 'src/app/agent/constants/agent-thinking-kind.enum';
import { AgentThinkingEvent } from 'src/app/agent/model/agent-thinking.model';
import { RunStats } from 'src/app/agent/model/agent-run.model';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeSubject } from 'src/app/shared/notice/constant/notice-subject.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { DialogueFixture } from 'src/testing/dialogue.fixture';
import { Fixtures } from 'src/testing/fixtures';
import { AgentConversationApi } from '../api/agent-conversation.api.service';
import { AgentConversationAuthor } from '../constants/agent-conversation-author.enum';
import { AgentConversationMessageKind } from '../constants/agent-conversation-message-kind.enum';
import { StoredThinkingStatus } from '../constants/stored-thinking-status.enum';
import {
    AgentConversationDetail,
    AgentConversationMessage,
    AgentConversationState,
    AgentStatus
} from '../model/agent-conversation.model';
import { AgentDialogueStore } from './agent-dialogue.store';

const ID = 4;
const { IDLE, QUEUED } = DialogueFixture;
const working = DialogueFixture.working.bind(DialogueFixture);
const message = DialogueFixture.message.bind(DialogueFixture);
const state = DialogueFixture.state.bind(DialogueFixture);
const detail = (agentStatus: AgentStatus = IDLE) => DialogueFixture.detail({}, agentStatus);

const reply = (overrides: Partial<AgentConversationMessage> = {}) =>
    message({
        idMessage: 11,
        author: AgentConversationAuthor.Agent,
        idUser: 9,
        idTask: 9,
        body: 'Here',
        createdAt: '2026-11-16T09:05:00Z',
        ...overrides
    });

const failure = () =>
    message({
        idMessage: 12,
        author: AgentConversationAuthor.System,
        kind: AgentConversationMessageKind.Error,
        body: 'dispatch_failed',
        idTask: 9
    });

function stats(totalTokensUsed: number): RunStats {
    return {
        totalTokensUsed,
        totalDurationMs: 0,
        totalToolCallsCount: 0,
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalCacheReadTokens: 0,
        totalCacheWriteTokens: 0,
        totalCostUsd: null,
        costEstimated: false,
        attemptsPerStage: {},
        failedAttempts: 0,
        tokensByModel: {}
    };
}

const thought = (text: string): AgentThinkingEvent => ({
    kind: AgentThinkingKind.Thinking,
    text,
    at: 1
});

const refusal = (status: number, code: string, translateKey: string) =>
    throwError(() => ({ status, error: { code, translateKey } }));

describe('AgentDialogueStore', () => {
    let store: AgentDialogueStore;
    let api: Record<string, ReturnType<typeof vi.fn>>;
    let notices: ReturnType<typeof DialogueFixture.notices>;

    beforeEach(() => {
        api = {
            loadOne$: vi.fn(() => of(detail())),
            loadMessages$: vi.fn(() => of([message()])),
            insertMessage$: vi.fn(() => of(message({ idMessage: 20, body: 'And now?' }))),
            retry$: vi.fn(() => of(undefined)),
            stop$: vi.fn(() => of(undefined)),
            stopQueued$: vi.fn(() => of(undefined)),
            settleDraft$: vi.fn(() => of(undefined)),
            updateSettings$: vi.fn(() => of(undefined)),
            loadThinking$: vi.fn(() => of({ events: [thought('stored')] }))
        };
        notices = DialogueFixture.notices();
        const injector = Injector.create({
            providers: [
                { provide: AgentConversationApi, useValue: api },
                { provide: NoticeService, useValue: notices },
                {
                    provide: AuthStore,
                    useValue: { getUser: () => Fixtures.user({ idUser: 1 }) }
                },
                { provide: DestroyRef, useValue: { onDestroy: () => () => undefined } }
            ]
        });
        store = runInInjectionContext(injector, () => new AgentDialogueStore());
    });

    function open(agentStatus: AgentStatus = IDLE, messages = [message()]): void {
        api['loadOne$'].mockReturnValue(of(detail(agentStatus)));
        api['loadMessages$'].mockReturnValue(of(messages));
        store.open(ID);
        api['loadOne$'].mockClear();
        api['loadMessages$'].mockClear();
    }

    function notifyMessage(
        source: AgentConversationMessage,
        change: Partial<AgentConversationState> = {},
        action = NoticeAction.Create
    ): void {
        notices.agentConversation$.next({
            subject: NoticeSubject.AgentConversation,
            action,
            payload: { ...source, ...state(change) }
        });
    }

    function notifyTurn(idConversation: number, idTask: number, agentStatus: AgentStatus): void {
        notices.agentConversationTurn$.next({
            subject: NoticeSubject.AgentConversationTurn,
            action: NoticeAction.Update,
            payload: { idConversation, idTask, ...state({ agentStatus }) }
        });
    }

    const bodies = () => store.entries().map(entry => entry.message?.message ?? entry.systemKey);

    describe('sending', () => {
        it('shows the message at once and replaces it with the stored copy', () => {
            const saved = new Subject<AgentConversationMessage>();
            api['insertMessage$'].mockReturnValue(saved);
            open();

            store.send('And now?');

            expect(bodies()).toEqual(['Where?', 'And now?']);
            expect(store.entries()[1].isPending).toBe(true);

            saved.next(message({ idMessage: 20, body: 'And now?' }));

            expect(bodies()).toEqual(['Where?', 'And now?']);
            expect(store.entries()[1].isPending).toBe(false);
        });

        it('takes a refused message back, says why and returns its text', () => {
            api['insertMessage$'].mockReturnValue(refusal(409, 'BUSY', 'error.busy'));
            open();

            store.send('And now?');

            expect(bodies()).toEqual(['Where?']);
            expect(store.sendError()).toBe('error.busy');
            expect(store.composerText()).toBe('And now?');
        });

        it('keeps the refusal of another dialogue to itself', () => {
            const saved = new Subject<AgentConversationMessage>();
            api['insertMessage$'].mockReturnValue(saved);
            open();
            store.send('And now?');

            store.open(5);
            saved.error({ status: 500 });

            expect(store.sendError()).toBeNull();
            expect(store.composerText()).toBe('');
        });
    });

    describe('Retry', () => {
        it('is offered on the newest failed turn until the turn is queued again', () => {
            open(IDLE, [message(), failure()]);
            expect(store.idMessageRetryable()).toBe(12);

            api['loadOne$'].mockReturnValue(of(detail(QUEUED)));
            store.retry();

            expect(api['retry$']).toHaveBeenCalledWith(ID);
            expect(store.idMessageRetryable()).toBeNull();
        });

        it('says why it was refused', () => {
            api['retry$'].mockReturnValue(refusal(409, 'NOT_RETRYABLE', 'error.not_retryable'));
            open(IDLE, [message(), failure()]);

            store.retry();

            expect(store.sendError()).toBe('error.not_retryable');
            expect(store.idMessageRetryable()).toBe(12);
        });
    });

    describe('Stop', () => {
        it('stops the running turn', () => {
            open(working(9));

            store.stop();

            expect(api['stop$']).toHaveBeenCalledWith(ID, 9);
        });

        it('stops the turn of a report', () => {
            open(working(9, 'report'));

            expect(store.isAnswering()).toBe(true);
            store.stop();

            expect(api['stop$']).toHaveBeenCalledWith(ID, 9);
        });

        it('cancels a turn that waits in the queue', () => {
            open(QUEUED);

            store.stop();

            expect(api['stopQueued$']).toHaveBeenCalledWith(ID);
            expect(api['stop$']).not.toHaveBeenCalled();
        });

        it('offers to stop the running turn when the waiting one has started meanwhile', () => {
            api['stopQueued$'].mockReturnValue(
                refusal(409, 'AGENT_CONVERSATION_NOT_ANSWERING', 'error.not_answering')
            );
            open(QUEUED);
            api['loadOne$'].mockReturnValue(of(detail(working(9))));

            store.stop();

            expect(store.sendError()).toBeNull();
            expect(store.isAnswering()).toBe(true);
            expect(store.idTaskLive()).toBe(9);
        });

        it('does nothing when no turn is under way', () => {
            open();

            store.stop();

            expect(api['stop$']).not.toHaveBeenCalled();
            expect(api['stopQueued$']).not.toHaveBeenCalled();
        });
    });

    describe('thinking', () => {
        it('is fetched once when an answer is opened', () => {
            open(IDLE, [message(), reply({ hasThinking: true })]);
            const answer = store.entries()[1];

            store.toggleThinking(answer);
            store.toggleThinking(answer);
            store.toggleThinking(answer);

            expect(api['loadThinking$']).toHaveBeenCalledTimes(1);
            expect(store.thinkingOf(answer)).toEqual([thought('stored')]);
        });

        it('asks again after a failure', () => {
            api['loadThinking$'].mockReturnValueOnce(throwError(() => new Error('boom')));
            open(IDLE, [message(), reply({ hasThinking: true })]);
            const answer = store.entries()[1];

            store.toggleThinking(answer);
            expect(store.thinkingStatusOf(answer)).toBe(StoredThinkingStatus.Failed);

            store.toggleThinking(answer);
            store.toggleThinking(answer);
            expect(store.thinkingStatusOf(answer)).toBe(StoredThinkingStatus.Ready);
        });

        it('that streamed whole is kept for the answer', () => {
            open(working(9));
            store.keepThinking({ idTask: 9, events: [thought('live')], hasGap: false });

            notifyMessage(reply());
            store.toggleThinking(store.entries()[1]);

            expect(store.thinkingOf(store.entries()[1])).toEqual([thought('live')]);
            expect(api['loadThinking$']).not.toHaveBeenCalled();
        });
    });

    describe('notices', () => {
        it('bring the answer and the new state without loading the detail', () => {
            open(working(9));

            notifyMessage(reply(), { stats: stats(500), taskDraftRequest: 'after_turn' });

            expect(bodies()).toEqual(['Where?', 'Here']);
            expect(store.isTurnUnderway()).toBe(false);
            expect(store.detail()?.stats?.totalTokensUsed).toBe(500);
            expect(store.detail()?.conversation.taskDraftRequest).toBe('after_turn');
            expect(store.detail()?.conversation.updatedAt).toBe('2026-11-16T09:05:00Z');
            expect(api['loadOne$']).not.toHaveBeenCalled();
        });

        it('start the turn without loading the detail', () => {
            open(QUEUED);

            notifyTurn(ID, 9, working(9));

            expect(store.isAnswering()).toBe(true);
            expect(store.idTaskLive()).toBe(9);
            expect(api['loadOne$']).not.toHaveBeenCalled();
        });

        it('put a turn back into the queue', () => {
            open(working(9));

            notifyTurn(ID, 10, QUEUED);

            expect(store.isAnswering()).toBe(false);
            expect(store.isQueued()).toBe(true);
        });

        it('refresh the usage of its own run only', () => {
            open();

            notices.agentStats$.next({ payload: { idRun: 31, stats: stats(900) } });
            expect(store.detail()?.stats).toBeNull();

            notices.agentStats$.next({ payload: { idRun: 30, stats: stats(700) } });
            expect(store.detail()?.stats?.totalTokensUsed).toBe(700);
        });

        it('replace a message whose content changed', () => {
            open();

            notifyMessage(message({ body: 'Where exactly?' }), {}, NoticeAction.Update);

            expect(bodies()).toEqual(['Where exactly?']);
        });

        it('settle the draft', () => {
            open();

            notices.agentConversationState$.next({
                action: NoticeAction.Update,
                payload: { idConversation: ID, ...state({ isDraftSettled: true }) }
            });

            expect(store.detail()?.conversation.isDraftSettled).toBe(true);
        });

        it('close the dialogue that was deleted elsewhere', () => {
            open();

            notices.agentConversationState$.next({
                action: NoticeAction.Delete,
                payload: { idConversation: ID }
            });

            expect(store.idConversation()).toBeNull();
            expect(store.entries()).toEqual([]);
        });

        it.each([
            [
                'a message',
                () =>
                    notices.agentConversation$.next({
                        subject: NoticeSubject.AgentConversation,
                        action: NoticeAction.Create,
                        payload: reply()
                    })
            ],
            [
                'a started turn',
                () =>
                    notices.agentConversationTurn$.next({
                        subject: NoticeSubject.AgentConversationTurn,
                        action: NoticeAction.Update,
                        payload: { idConversation: ID, idTask: 9 }
                    })
            ],
            [
                'a settled draft',
                () =>
                    notices.agentConversationState$.next({
                        subject: NoticeSubject.AgentConversationState,
                        action: NoticeAction.Update,
                        payload: { idConversation: ID }
                    })
            ]
        ])('of %s without the state load the detail', (_, notify) => {
            open(QUEUED);
            api['loadOne$'].mockReturnValue(of(detail(working())));

            notify();

            expect(api['loadOne$']).toHaveBeenCalledOnce();
            expect(store.isAnswering()).toBe(true);
            expect(store.idTaskLive()).toBe(9);
        });

        it('of another dialogue change nothing', () => {
            open();

            notifyMessage(reply({ idConversation: 5 }), { stats: stats(500) });
            notifyTurn(5, 9, working(9));
            notices.agentConversationState$.next({
                action: NoticeAction.Delete,
                payload: { idConversation: 5 }
            });

            expect(bodies()).toEqual(['Where?']);
            expect(store.isAnswering()).toBe(false);
            expect(store.detail()?.stats).toBeNull();
            expect(store.idConversation()).toBe(ID);
        });

        it('win over a detail that was requested before them', () => {
            open();
            const stale = new Subject<AgentConversationDetail>();
            api['loadOne$'].mockReturnValueOnce(stale).mockReturnValue(of(detail(working(9))));

            store.reload();
            notifyTurn(ID, 9, working(9));
            stale.next(detail(QUEUED));

            expect(store.isAnswering()).toBe(true);
        });
    });

    describe('about a report', () => {
        const content = {
            definition: { v: 1, filters: [], blocks: [] },
            reportUpdateAt: '2026-12-30T10:00:00Z'
        };

        it('sends the content of the editor with the message', () => {
            api['insertMessage$'].mockReturnValue(new Subject());
            open();

            store.send('Add a chart', content);

            expect(api['insertMessage$']).toHaveBeenCalledWith(ID, 'Add a chart', content);
            expect(store.messages().at(-1)).toMatchObject(content);
        });

        it('sends the current content with Retry', () => {
            open(IDLE, [message(), failure()]);

            store.retry(content);

            expect(api['retry$']).toHaveBeenCalledWith(ID, content);
        });

        it('is busy from the send until the state of the turn is known', () => {
            const saved = new Subject<AgentConversationMessage>();
            const queued = new Subject<AgentConversationDetail>();
            api['insertMessage$'].mockReturnValue(saved);
            open();
            store.send('Add a chart', content);
            expect(store.isBusy()).toBe(true);

            api['loadOne$'].mockReturnValue(queued);
            saved.next(message({ idMessage: 20, body: 'Add a chart' }));
            saved.complete();
            expect(store.isBusy()).toBe(true);

            queued.next(detail(QUEUED));
            queued.complete();
            expect(store.isSending()).toBe(false);
            expect(store.isBusy()).toBe(true);
        });

        it('keeps a stored message when only the state could not be loaded', () => {
            open();
            api['loadOne$'].mockReturnValue(throwError(() => ({ status: 500 })));

            store.send('And now?');

            expect(bodies()).toEqual(['Where?', 'And now?']);
            expect(store.sendError()).toBeNull();
            expect(store.isSending()).toBe(false);
        });

        it('settles the draft at once and restores it when the server refuses', () => {
            const settled = new Subject<void>();
            api['settleDraft$'].mockReturnValue(settled);
            open();

            store.settleDraft();
            expect(api['settleDraft$']).toHaveBeenCalledWith(ID);
            expect(store.detail()?.conversation.isDraftSettled).toBe(true);

            settled.error({ status: 500 });
            expect(store.detail()?.conversation.isDraftSettled).toBe(false);
        });

        it('closes a dialogue that is gone after the connection was lost', () => {
            open(working(9));
            api['loadOne$'].mockReturnValue(throwError(() => ({ status: 404 })));

            notices.opened$.next(undefined);

            expect(store.idConversation()).toBeNull();
        });
    });

    it('catches up over REST after the connection was lost', () => {
        open(working(9));
        api['loadOne$'].mockReturnValue(of(detail()));
        api['loadMessages$'].mockReturnValue(of([message(), reply()]));

        notices.opened$.next(undefined);

        expect(bodies()).toEqual(['Where?', 'Here']);
        expect(store.isTurnUnderway()).toBe(false);
    });

    it('shows a message once when it was loaded before the server confirmed it', () => {
        open();
        const inserted$ = new Subject<AgentConversationMessage>();
        api['insertMessage$'].mockReturnValueOnce(inserted$).mockReturnValueOnce(new Subject());
        store.send('And now?');
        store.send('And now?');
        const saved = message({ idMessage: 20, body: 'And now?' });
        api['loadMessages$'].mockReturnValue(of([message(), saved]));

        notices.opened$.next(undefined);
        inserted$.next(saved);
        notifyMessage(saved);

        expect(store.messages().map(m => m.idMessage)).toEqual([10, 20, -2]);
    });

    it.each(['loadOne$', 'loadMessages$'])(
        'tells that %s failed until a new connection loads it',
        request => {
            api[request].mockReturnValueOnce(throwError(() => ({ status: 500 })));
            store.open(ID);
            expect(store.hasLoadFailed()).toBe(true);

            notices.opened$.next(undefined);

            expect(store.hasLoadFailed()).toBe(false);
            expect(store.isLoaded()).toBe(true);
        }
    );

    it('keeps what it shows when loading after a lost connection fails', () => {
        open();
        api['loadOne$'].mockReturnValue(throwError(() => ({ status: 500 })));
        api['loadMessages$'].mockReturnValue(throwError(() => ({ status: 500 })));

        notices.opened$.next(undefined);

        expect(store.hasLoadFailed()).toBe(false);
        expect(bodies()).toEqual(['Where?']);
    });

    it('loads nothing on a new connection while no dialogue is open', () => {
        notices.opened$.next(undefined);

        expect(api['loadOne$']).not.toHaveBeenCalled();
    });
});
