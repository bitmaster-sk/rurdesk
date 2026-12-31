import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { UiModule } from 'src/app/ui/ui.module';
import { DialogueFixture } from 'src/testing/dialogue.fixture';
import { Fixtures } from 'src/testing/fixtures';
import { MessageEditorStub, TablerIconStub } from 'src/testing/stubs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentConversationApi } from '../../api/agent-conversation.api.service';
import { AgentConversationAuthor } from '../../constants/agent-conversation-author.enum';
import { AgentConversationMessageKind } from '../../constants/agent-conversation-message-kind.enum';
import { AgentConversationMessage } from '../../model/agent-conversation.model';
import { AgentDialogueStore } from '../../store/agent-dialogue.store';
import { DialogueThreadComponent } from './dialogue-thread.component';

const FAILED = DialogueFixture.message({
    author: AgentConversationAuthor.System,
    kind: AgentConversationMessageKind.Error,
    body: 'dispatch_failed'
});

describe('DialogueThreadComponent', () => {
    const loadMessages$ = vi.fn();
    let fixture: ComponentFixture<DialogueThreadComponent>;

    beforeEach(() => {
        TestBed.configureTestingModule({
            declarations: [DialogueThreadComponent],
            imports: [TranslateModule.forRoot(), UiModule, TablerIconStub, MessageEditorStub],
            providers: [
                AgentDialogueStore,
                { provide: NoticeService, useValue: DialogueFixture.notices() },
                { provide: AuthStore, useValue: { getUser: () => Fixtures.user() } },
                {
                    provide: AgentConversationApi,
                    useValue: { loadOne$: () => of(DialogueFixture.detail()), loadMessages$ }
                }
            ]
        });
        // The rows of messages have tests of their own; only the system line is shown here.
        TestBed.overrideComponent(DialogueThreadComponent, { set: { styles: [''] } });
    });

    function render(messages: AgentConversationMessage[]): HTMLElement {
        loadMessages$.mockReturnValue(of(messages));
        TestBed.inject(AgentDialogueStore).open(4);
        fixture = TestBed.createComponent(DialogueThreadComponent);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it('invites to the first message with the words of its host', () => {
        const element = render([]);
        fixture.componentRef.setInput('emptyKey', 'REPORT.AI.EMPTY');
        fixture.detectChanges();
        expect(element.textContent).toContain('REPORT.AI.EMPTY');
    });

    it('keeps the composer but lets nothing be written while it is disabled', () => {
        const element = render([]);
        const editor = element.querySelector('app-message-editor')!;
        expect(editor.closest('[inert]')).toBeNull();

        fixture.componentRef.setInput('isComposerDisabled', true);
        fixture.detectChanges();
        expect(element.querySelector('app-message-editor')).toBe(editor);
        expect(editor.closest('[inert]')).not.toBeNull();
    });

    it('offers Retry only when the host allows it', () => {
        const retried = vi.fn();
        const element = render([FAILED]);
        fixture.componentInstance.retry.subscribe(retried);
        const button = () =>
            element.querySelector<HTMLButtonElement>('[data-testid="chat-retry"] button')!;
        button().click();
        expect(retried).toHaveBeenCalledTimes(1);

        fixture.componentRef.setInput('isRetryDisabled', true);
        fixture.detectChanges();
        expect(button().disabled).toBe(true);
    });
});
