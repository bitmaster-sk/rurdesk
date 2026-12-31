import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { MarkdownModule } from 'ngx-markdown';
import { NEVER, Subject, of } from 'rxjs';
import { AgentThinkingKind } from 'src/app/agent/constants/agent-thinking-kind.enum';
import { AgentThinkingEvent } from 'src/app/agent/model/agent-thinking.model';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeSubject } from 'src/app/shared/notice/constant/notice-subject.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { DialogueFixture } from 'src/testing/dialogue.fixture';
import { Fixtures } from 'src/testing/fixtures';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentDialogueModule } from '../../agent-dialogue.module';
import { AgentConversationApi } from '../../api/agent-conversation.api.service';
import { AgentConversationAuthor } from '../../constants/agent-conversation-author.enum';
import { AgentConversationMessage } from '../../model/agent-conversation.model';
import { AgentDialogueStore } from '../../store/agent-dialogue.store';
import { DialogueThreadComponent } from './dialogue-thread.component';

const ID_CONVERSATION = 4;
const ID_TASK = 9;

const thought = (text: string): AgentThinkingEvent => ({
    kind: AgentThinkingKind.Thinking,
    text,
    at: 1
});

/** The host keeps the store while the thread is closed and opened again, as the report panel does. */
describe('DialogueThreadComponent closed and opened again', () => {
    const loadOne$ = vi.fn();
    const insertMessage$ = vi.fn();
    const loadThinking$ = vi.fn();
    let notices: ReturnType<typeof DialogueFixture.notices>;
    let store: AgentDialogueStore;
    let fixture: ComponentFixture<DialogueThreadComponent>;

    beforeEach(() => {
        vi.clearAllMocks();
        loadOne$.mockReturnValue(of(DialogueFixture.detail()));
        notices = DialogueFixture.notices();
        TestBed.configureTestingModule({
            imports: [
                AgentDialogueModule,
                MarkdownModule.forRoot(),
                TranslateModule.forRoot(),
                NoopAnimationsModule
            ],
            providers: [
                provideRouter([]),
                AgentDialogueStore,
                {
                    provide: NoticeService,
                    useValue: { ...notices, issue$: NEVER, wikiPage$: NEVER }
                },
                { provide: AuthStore, useValue: { getUser: () => Fixtures.user() } },
                {
                    provide: AgentConversationApi,
                    useValue: {
                        loadOne$,
                        loadMessages$: () => of([]),
                        insertMessage$,
                        loadThinking$
                    }
                }
            ]
        });
        store = TestBed.inject(AgentDialogueStore);
    });

    function openThread(): void {
        fixture = TestBed.createComponent(DialogueThreadComponent);
        fixture.componentInstance.send.subscribe(text => store.send(text));
        fixture.detectChanges();
    }

    const editor = () =>
        (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.editor__content')!;

    function type(text: string): void {
        editor().textContent = text;
        editor().dispatchEvent(new InputEvent('input', { bubbles: true }));
        fixture.detectChanges();
    }

    function sendTyped(): void {
        editor().dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })
        );
        fixture.detectChanges();
    }

    it('still has the message that was being written', () => {
        store.open(ID_CONVERSATION);
        openThread();
        type('Add a chart');

        fixture.destroy();
        openThread();

        expect(editor().textContent).toBe('Add a chart');
    });

    it('starts empty after the message was sent', () => {
        insertMessage$.mockReturnValue(new Subject());
        store.open(ID_CONVERSATION);
        openThread();
        type('Add a chart');
        sendTyped();
        expect(insertMessage$).toHaveBeenCalledWith(ID_CONVERSATION, 'Add a chart');
        expect(editor().textContent).toBe('');

        fixture.destroy();
        openThread();

        expect(editor().textContent).toBe('');
    });

    it('has the message back that was refused meanwhile', () => {
        const saved = new Subject<AgentConversationMessage>();
        insertMessage$.mockReturnValue(saved);
        store.open(ID_CONVERSATION);
        openThread();
        type('Add a chart');
        sendTyped();

        fixture.destroy();
        saved.error({ status: 500 });
        openThread();

        expect(editor().textContent).toBe('Add a chart');
    });

    it('does not carry the text into another dialogue', () => {
        store.open(ID_CONVERSATION);
        openThread();
        type('Add a chart');

        store.open(5);
        fixture.detectChanges();

        expect(editor().textContent).toBe('');
    });

    it('shows the whole thinking of a turn that ended meanwhile', () => {
        loadOne$.mockReturnValue(of(DialogueFixture.detail({}, DialogueFixture.working(ID_TASK))));
        loadThinking$.mockReturnValue(of({ stage: 'chat', events: [], lastSeq: 0 }));
        store.open(ID_CONVERSATION);
        openThread();
        notices.agentThinking$.next({
            subject: NoticeSubject.AgentThinking,
            action: NoticeAction.Update,
            payload: {
                idConversation: ID_CONVERSATION,
                idRun: store.detail()!.conversation.idRun,
                idTask: ID_TASK,
                stage: 'chat',
                seq: 1,
                events: [thought('first')]
            }
        });
        fixture.detectChanges();

        fixture.destroy();
        const reply = DialogueFixture.message({
            idMessage: 11,
            author: AgentConversationAuthor.Agent,
            idUser: 9,
            idTask: ID_TASK,
            hasThinking: true,
            body: 'Done'
        });
        notices.agentConversation$.next({
            subject: NoticeSubject.AgentConversation,
            action: NoticeAction.Create,
            payload: { ...reply, ...DialogueFixture.state() }
        });
        loadThinking$.mockReturnValue(of({ events: [thought('first'), thought('second')] }));
        openThread();
        const answer = store.entries().at(-1)!;
        store.toggleThinking(answer);

        expect(store.thinkingOf(answer).map(event => event.text)).toEqual(['first', 'second']);
    });
});
