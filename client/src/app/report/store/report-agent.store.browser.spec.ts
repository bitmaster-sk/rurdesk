import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentConversationApi } from 'src/app/agent-dialogue/api/agent-conversation.api.service';
import { AgentConversationAuthor } from 'src/app/agent-dialogue/constants/agent-conversation-author.enum';
import { AgentConversationMessageKind } from 'src/app/agent-dialogue/constants/agent-conversation-message-kind.enum';
import {
    AgentConversationMessage,
    AgentConversationState,
    AgentStatus
} from 'src/app/agent-dialogue/model/agent-conversation.model';
import { AgentDialogueStore } from 'src/app/agent-dialogue/store/agent-dialogue.store';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { SprintApi } from 'src/app/issue/api/sprint.api.service';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { DialogueFixture } from 'src/testing/dialogue.fixture';
import { Fixtures } from 'src/testing/fixtures';
import { ReportFixture } from 'src/testing/report.fixture';
import { ReportApi } from '../api/report.api.service';
import { Report, ReportDefinition } from '../model/report.model';
import { ReportAccessService } from '../service/report-access.service';
import { ReportAgentStore } from './report-agent.store';
import { ReportStore } from './report.store';

const REPORT = ReportFixture.report();
const { IDLE, QUEUED } = DialogueFixture;
const WORKING = DialogueFixture.working(9, 'report');

const titled = (title: string): ReportDefinition => ({
    ...REPORT.definition,
    blocks: [{ ...REPORT.definition.blocks[0], title }]
});

const asked = (definition: ReportDefinition, over: Partial<AgentConversationMessage> = {}) =>
    DialogueFixture.message({ definition, reportUpdateAt: REPORT.updateAt, ...over });

const drafted = (definition: ReportDefinition, over: Partial<AgentConversationMessage> = {}) =>
    DialogueFixture.message({
        idMessage: 11,
        author: AgentConversationAuthor.Agent,
        kind: AgentConversationMessageKind.ReportDraft,
        body: 'Here it is',
        idTask: 9,
        definition,
        ...over
    });

const failed = () =>
    DialogueFixture.message({
        idMessage: 12,
        author: AgentConversationAuthor.System,
        kind: AgentConversationMessageKind.Error,
        body: 'dispatch_failed',
        idTask: 9
    });

describe('ReportAgentStore', () => {
    const canManage = vi.fn();
    let api: Record<string, ReturnType<typeof vi.fn>>;
    let reportApi: Record<string, ReturnType<typeof vi.fn>>;
    let notices: ReturnType<typeof DialogueFixture.notices>;
    let agent: ReportAgentStore;
    let report: ReportStore;

    beforeEach(() => {
        vi.resetAllMocks();
        canManage.mockReturnValue(true);
        notices = DialogueFixture.notices();
        api = {
            loadByReport$: vi.fn(() => of(null)),
            loadOne$: vi.fn(() => of(DialogueFixture.detail({ idReport: 5 }))),
            loadMessages$: vi.fn(() => of([])),
            insert$: vi.fn(() => of(DialogueFixture.conversation({ idReport: 5 }))),
            insertMessage$: vi.fn((_: number, body: string, content: object) =>
                of(DialogueFixture.message({ idMessage: 20, body, ...content }))
            ),
            retry$: vi.fn(() => of(undefined)),
            settleDraft$: vi.fn(() => of(undefined)),
            delete$: vi.fn(() => of(undefined))
        };
        reportApi = {
            loadOne$: vi.fn(() => of(ReportFixture.report())),
            query$: vi.fn(() => of(ReportFixture.answer())),
            loadOptions$: vi.fn(() => of(ReportFixture.options)),
            loadCatalog$: vi.fn(() => of(ReportFixture.catalog)),
            updateDefinition$: vi.fn((_: Report, definition: ReportDefinition) =>
                of(ReportFixture.report({ definition }))
            )
        };
        TestBed.configureTestingModule({
            providers: [
                ReportStore,
                ReportAgentStore,
                AgentDialogueStore,
                { provide: AgentConversationApi, useValue: api },
                { provide: ReportApi, useValue: reportApi },
                { provide: SprintApi, useValue: { loadByProject$: () => of([]) } },
                { provide: ReportAccessService, useValue: { canManage } },
                { provide: NoticeService, useValue: notices },
                {
                    provide: AuthStore,
                    useValue: { getUser: () => Fixtures.user({ idUser: 1 }), user: signal(null) }
                }
            ]
        });
        report = TestBed.inject(ReportStore);
        agent = TestBed.inject(ReportAgentStore);
    });

    /** Opens the page of the report, with the dialogue when it has messages. */
    function open(
        messages: AgentConversationMessage[] | null = [],
        agentStatus: AgentStatus = IDLE,
        isDraftSettled = false
    ): void {
        const conversation = { idReport: 5, isDraftSettled };
        api['loadByReport$'].mockReturnValue(
            of(messages && DialogueFixture.conversation(conversation))
        );
        api['loadOne$'].mockReturnValue(of(DialogueFixture.detail(conversation, agentStatus)));
        api['loadMessages$'].mockReturnValue(of(messages ?? []));
        report.load(3, 5, null);
        TestBed.tick();
    }

    function send(text = 'Add a chart'): void {
        api['loadOne$'].mockReturnValue(of(DialogueFixture.detail({ idReport: 5 }, QUEUED)));
        agent.send(text);
        TestBed.tick();
    }

    function notify(
        message: AgentConversationMessage,
        change: Partial<AgentConversationState> = {},
        action = NoticeAction.Create
    ): void {
        notices.agentConversation$.next({
            action,
            payload: { ...message, ...DialogueFixture.state(change) }
        });
        TestBed.tick();
    }

    function editByHand(title: string): void {
        report.edit(titled(title));
        TestBed.tick();
    }

    const titles = () => report.definition()!.blocks.map(({ title }) => title);

    it('loads no dialogue for who may not change the report', () => {
        canManage.mockReturnValue(false);
        open();

        expect(api['loadByReport$']).not.toHaveBeenCalled();
    });

    describe('starting', () => {
        const choice = { idUserAgent: 9, model: null, effort: null };

        it('creates the dialogue of the report', () => {
            open(null);
            expect(agent.isWithoutDialogue()).toBe(true);

            agent.start(choice);

            expect(api['insert$']).toHaveBeenCalledWith({ ...choice, idReport: 5 });
            expect(agent.dialogue.idConversation()).toBe(4);
            expect(agent.isWithoutDialogue()).toBe(false);
        });

        it('opens the dialogue another tab has started meanwhile', () => {
            open(null);
            api['insert$'].mockReturnValue(
                throwError(() => ({
                    status: 409,
                    error: { code: 'AGENT_CONVERSATION_REPORT_EXISTS' }
                }))
            );
            api['loadByReport$'].mockReturnValue(of(DialogueFixture.conversation()));

            agent.start(choice);

            expect(agent.dialogue.idConversation()).toBe(4);
        });
    });

    it.each(['loadOne$', 'loadMessages$'])('can be loaded again after %s failed', request => {
        const load = api[request];
        open([asked(titled('Sent')), drafted(titled('Drafted'))]);
        const loaded = load.getMockImplementation()!;
        load.mockReturnValue(throwError(() => ({ status: 500 })));
        agent.dialogue.open(4);
        expect(agent.hasLoadFailed()).toBe(true);

        const answer$ = new Subject<unknown>();
        api['loadByReport$'].mockReturnValue(answer$);
        load.mockImplementation(loaded);
        agent.load();
        expect(agent.hasLoadFailed()).toBe(false);
        expect(agent.isWithoutDialogue()).toBe(false);

        answer$.next(DialogueFixture.conversation({ idReport: 5 }));
        TestBed.tick();
        expect(agent.dialogue.isLoaded()).toBe(true);
        expect(agent.dialogue.messages()).toHaveLength(2);
    });

    describe('a turn', () => {
        it('sends the edited content and locks it until the agent asks', () => {
            open();
            report.startEdit();
            editByHand('By hand');

            send();

            expect(api['insertMessage$']).toHaveBeenCalledWith(4, 'Add a chart', {
                definition: titled('By hand'),
                reportUpdateAt: REPORT.updateAt
            });
            expect(report.isLocked()).toBe(true);

            notify(
                drafted(REPORT.definition, {
                    kind: AgentConversationMessageKind.Text,
                    definition: null
                })
            );
            expect(report.isLocked()).toBe(false);
            expect(titles()).toEqual(['By hand']);
            expect(agent.offer()).toBeNull();
        });

        it('opens the report for changes when it is only shown', () => {
            open();

            send();

            expect(report.isEditing()).toBe(true);
        });

        it('puts the draft into the editor as an unsaved change that can be undone', () => {
            open();
            report.startEdit();
            editByHand('By hand');
            send();

            notify(drafted(titled('From the agent')));

            expect(titles()).toEqual(['From the agent']);
            expect(report.isChanged()).toBe(true);
            expect(report.isLocked()).toBe(false);
            expect(agent.offer()).toBeNull();

            agent.undo();

            expect(titles()).toEqual(['By hand']);
            expect(api['settleDraft$']).toHaveBeenCalledWith(4);
        });

        it('leaves the content alone after an error, and Retry sends what is in the editor', () => {
            open();
            report.startEdit();
            editByHand('By hand');
            send();
            notify(failed());
            expect(report.isLocked()).toBe(false);
            expect(titles()).toEqual(['By hand']);

            editByHand('Fixed');
            api['loadOne$'].mockReturnValue(of(DialogueFixture.detail({ idReport: 5 }, QUEUED)));
            agent.retry();
            TestBed.tick();

            expect(api['retry$'].mock.lastCall).toMatchObject([4, { definition: titled('Fixed') }]);
            expect(report.isLocked()).toBe(true);
            expect(titles()).toEqual(['Fixed']);
        });

        it('stays locked when the notice of the sent message comes after the answer to the request', () => {
            open();
            send();

            notify(asked(REPORT.definition, { idMessage: 20 }), { agentStatus: WORKING });

            expect(report.isLocked()).toBe(true);
        });

        it('unlocks the editor when the message is refused', () => {
            open();
            api['insertMessage$'].mockReturnValue(throwError(() => ({ status: 403 })));

            agent.send('Add a chart');
            TestBed.tick();

            expect(report.isLocked()).toBe(false);
        });

        it('is not sent while a dialog of the report is open or the report is being saved', () => {
            open();
            agent.isDialogOpen.set(true);
            expect(agent.canSend()).toBe(false);
            agent.isDialogOpen.set(false);

            report.startEdit();
            editByHand('By hand');
            reportApi['updateDefinition$'].mockReturnValue(new Subject());
            report.saveEdit$().subscribe();

            expect(agent.canSend()).toBe(false);
        });

        it('takes the draft it missed while the connection was lost', () => {
            open();
            send();
            api['loadOne$'].mockReturnValue(of(DialogueFixture.detail({ idReport: 5 })));
            api['loadMessages$'].mockReturnValue(
                of([
                    asked(REPORT.definition, { idMessage: 20 }),
                    drafted(titled('Missed'), { idMessage: 21 })
                ])
            );

            notices.opened$.next(undefined);
            TestBed.tick();

            expect(titles()).toEqual(['Missed']);
            expect(report.isLocked()).toBe(false);
        });
    });

    describe('settling', () => {
        beforeEach(() => {
            open();
            send();
            notify(drafted(titled('From the agent')));
        });

        it('happens with a save', () => {
            report.saveEdit$().subscribe();
            agent.settle();

            expect(api['settleDraft$']).toHaveBeenCalledTimes(1);
        });

        it('does not happen twice', () => {
            agent.settle();
            agent.settle();

            expect(api['settleDraft$']).toHaveBeenCalledTimes(1);
        });
    });

    describe('coming back to the page', () => {
        it('locks the content that was sent while the turn still runs', () => {
            open([asked(titled('Sent'))], WORKING);

            expect(titles()).toEqual(['Sent']);
            expect(report.isLocked()).toBe(true);
            expect(agent.isOpen()).toBe(true);

            notify(drafted(titled('From the agent')));

            expect(titles()).toEqual(['From the agent']);
            expect(report.isLocked()).toBe(false);
        });

        it.each([
            ['the draft', [asked(REPORT.definition), drafted(titled('Unfinished'))]],
            ['the sent content after an error', [asked(titled('Unfinished')), failed()]],
            [
                'the sent content after a question',
                [
                    asked(titled('Unfinished')),
                    drafted(REPORT.definition, {
                        kind: AgentConversationMessageKind.Text,
                        definition: null
                    })
                ]
            ]
        ])('offers %s and waits with messages and Retry for the choice', (_, messages) => {
            open(messages);

            expect(report.isEditing()).toBe(false);
            expect(agent.offer()).toEqual({ isReportChanged: false });
            expect(agent.canSend()).toBe(false);
            agent.send('More');
            agent.retry();
            expect(api['insertMessage$']).not.toHaveBeenCalled();
            expect(api['retry$']).not.toHaveBeenCalled();

            agent.useOffer();
            TestBed.tick();

            expect(titles()).toEqual(['Unfinished']);
            expect(agent.offer()).toBeNull();
            expect(agent.canSend()).toBe(true);
            expect(api['settleDraft$']).not.toHaveBeenCalled();
        });

        it('forgets the draft on request', () => {
            open([asked(REPORT.definition), drafted(titled('Unfinished'))]);

            agent.discardOffer();

            expect(agent.offer()).toBeNull();
            expect(api['settleDraft$']).toHaveBeenCalledWith(4);
            expect(report.isEditing()).toBe(false);
        });

        it('does not put content over a report that has changed since', () => {
            reportApi['loadOne$'].mockReturnValue(
                of(
                    ReportFixture.report({
                        definition: titled('By somebody else'),
                        updateAt: '2099-01-01T00:00:00Z'
                    })
                )
            );
            open([asked(titled('Sent'))], WORKING);

            expect(report.isLocked()).toBe(false);
            expect(report.isEditing()).toBe(false);
            expect(titles()).toEqual(['By somebody else']);

            notify(drafted(titled('Drafted')));

            expect(titles()).toEqual(['By somebody else']);
            expect(agent.offer()).toEqual({ isReportChanged: true });
        });

        it('warns that the report has changed since', () => {
            open([
                asked(REPORT.definition, { reportUpdateAt: '2020-01-01T00:00:00Z' }),
                drafted(titled('Unfinished'))
            ]);

            expect(agent.offer()).toEqual({ isReportChanged: true });
        });

        it('offers nothing that is settled or the same as the report', () => {
            open([asked(REPORT.definition), drafted(titled('Old'))], IDLE, true);
            expect(agent.offer()).toBeNull();

            open([asked(REPORT.definition), drafted(REPORT.definition)]);
            expect(agent.offer()).toBeNull();
        });
    });

    describe('another tab', () => {
        it('that was open is not locked by a turn and gets the draft as an offer', () => {
            open();
            report.startEdit();
            editByHand('Mine');

            notify(asked(titled('Theirs'), { idMessage: 30 }), { agentStatus: QUEUED });
            expect(report.isLocked()).toBe(false);
            expect(agent.canSend()).toBe(false);

            notify(drafted(titled('From the agent'), { idMessage: 31 }));
            expect(titles()).toEqual(['Mine']);
            expect(agent.offer()).toEqual({ isReportChanged: false });

            agent.useOffer();
            TestBed.tick();
            expect(titles()).toEqual(['From the agent']);

            agent.undo();
            expect(titles()).toEqual(['Mine']);
        });

        it('that sent the previous turn keeps its changes when the next one comes from elsewhere', () => {
            open();
            send();
            notify(drafted(titled('First')));
            editByHand('Mine');

            notify(asked(titled('Theirs'), { idMessage: 30 }), { agentStatus: WORKING });
            expect(report.isLocked()).toBe(false);
            notify(drafted(titled('Second'), { idMessage: 31 }));

            expect(titles()).toEqual(['Mine']);
            expect(agent.offer()).not.toBeNull();
        });

        it('does not take the Retry of another tab for its own', () => {
            open();
            send();
            notify(failed());
            editByHand('Mine');

            notify(
                asked(titled('Theirs'), { idMessage: 20 }),
                { agentStatus: QUEUED },
                NoticeAction.Update
            );

            expect(report.isLocked()).toBe(false);
        });

        it('asks for nothing when the message belongs to another report', () => {
            open(null);
            api['loadByReport$'].mockClear();

            notify(asked(titled('Other')), { idReport: 6 });
            expect(api['loadByReport$']).not.toHaveBeenCalled();

            notify(asked(titled('Mine')), { idReport: 5 });
            expect(api['loadByReport$']).toHaveBeenCalledTimes(1);
        });

        it('follows a dialogue that was started elsewhere', () => {
            open(null);
            api['loadByReport$'].mockReturnValue(of(DialogueFixture.conversation()));
            api['loadOne$'].mockReturnValue(of(DialogueFixture.detail({ idReport: 5 }, WORKING)));
            api['loadMessages$'].mockReturnValue(of([asked(titled('Theirs'))]));

            notify(asked(titled('Theirs')), { agentStatus: QUEUED });

            expect(agent.dialogue.idConversation()).toBe(4);
            expect(report.isLocked()).toBe(false);
            expect(report.isEditing()).toBe(false);
        });
    });

    it('starts over without the dialogue and unlocks what is in the editor', () => {
        open();
        report.startEdit();
        editByHand('By hand');
        send();

        agent.startOver();
        TestBed.tick();

        expect(api['delete$']).toHaveBeenCalledWith(4);
        expect(agent.isWithoutDialogue()).toBe(true);
        expect(report.isLocked()).toBe(false);
        expect(titles()).toEqual(['By hand']);
    });
});
