import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Component, viewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslateModule } from '@ngx-translate/core';
import { MessageEditorComponent } from './message-editor.component';
import { EditorSelection } from './editor-selection';
import { EditorText } from './editor-text';
import { MessageModule } from '../../message.module';
import { User } from 'src/app/auth/model/user.model';

// Host so we can bind [message]/(messageChange) declaratively.
@Component({
    standalone: false,
    template: `
        <app-message-editor
            [mode]="mode"
            [change]="change"
            [message]="message"
            [mentionCandidates]="mentionCandidates"
            (messageChange)="onMessageChange($event)"
            (cancelled)="onCancelled()"
        ></app-message-editor>
    `
})
class HostComponent {
    public readonly editor = viewChild.required(MessageEditorComponent);
    public mode: 'edit' | 'create' = 'create';
    public change: 'onaction' | 'onchange' | 'onblur' = 'onaction';
    public message = '';
    public mentionCandidates: User[] = [];
    public emitted: string[] = [];
    public cancelCount = 0;
    public onMessageChange(v: string): void {
        this.emitted.push(v);
    }
    public onCancelled(): void {
        this.cancelCount++;
    }
}

function editorEl(fixture: ComponentFixture<HostComponent>): HTMLDivElement {
    return fixture.nativeElement.querySelector('.editor__content') as HTMLDivElement;
}

function placeCaretAtEnd(el: HTMLElement): void {
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
}

function selectAll(el: HTMLElement): void {
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
}

describe('MessageEditorComponent (contenteditable)', () => {
    let fixture: ComponentFixture<HostComponent>;
    let host: HostComponent;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [
                MessageModule,
                ReactiveFormsModule,
                NoopAnimationsModule,
                TranslateModule.forRoot()
            ]
        }).compileComponents();
        fixture = TestBed.createComponent(HostComponent);
        host = fixture.componentInstance;
        // Individual tests configure host props then call initFixture() so the
        // first change detection sees the final inputs (avoids NG0100 in the host).
    });

    async function initFixture(): Promise<void> {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    }

    afterEach(() => {
        fixture.destroy();
    });

    it('serializes typed text to the message model on send', async () => {
        await initFixture();
        const el = editorEl(fixture);
        el.textContent = 'hello world';
        placeCaretAtEnd(el);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        // Typing alone must NOT emit in onaction mode (would post per keystroke).
        expect(host.emitted).toEqual([]);

        // Ctrl+Enter = send.
        el.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: 'Enter',
                ctrlKey: true,
                bubbles: true
            })
        );
        fixture.detectChanges();
        await fixture.whenStable();

        expect(host.emitted).toContain('hello world');
        expect(host.editor().message()).toBe('hello world');
    });

    it('tells whether there is any text to send', async () => {
        host.mode = 'edit';
        host.message = 'hello';
        await initFixture();
        expect(host.editor().isEmpty()).toBe(false);

        const el = editorEl(fixture);
        el.textContent = '   ';
        placeCaretAtEnd(el);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        expect(host.editor().isEmpty()).toBe(true);
    });

    it('hydrates an existing body with a chip in edit mode and round-trips', async () => {
        host.mode = 'edit';
        host.message = 'hello @[Jan](user:1)';
        await initFixture();

        const el = editorEl(fixture);
        const chips = el.querySelectorAll('.mention-chip');
        expect(chips.length).toBe(1);
        expect(chips[0].textContent).toBe('@Jan');
        expect(EditorText.serialize(el)).toBe('hello @[Jan](user:1)');
    });

    it('closes an unchanged edit on save instead of doing nothing', async () => {
        host.mode = 'edit';
        host.message = 'unchanged';
        await initFixture();

        editorEl(fixture).dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true })
        );
        fixture.detectChanges();

        expect(host.emitted).toEqual([]);
        expect(host.cancelCount).toBe(1);
    });

    it('saves a changed edit without cancelling', async () => {
        host.mode = 'edit';
        host.message = 'old';
        await initFixture();
        const el = editorEl(fixture);
        el.textContent = 'new';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        el.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true })
        );
        fixture.detectChanges();

        expect(host.emitted).toEqual(['new']);
        expect(host.cancelCount).toBe(0);
    });

    it('Bold toolbar wraps the current selection in **; model/emit only on send (onaction)', async () => {
        await initFixture();
        const el = editorEl(fixture);
        el.textContent = 'abc';
        placeCaretAtEnd(el);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        selectAll(el);
        host.editor().onBold();
        fixture.detectChanges();
        await fixture.whenStable();

        // The toolbar edit wraps the selection in the DOM…
        expect(EditorText.serialize(el)).toBe('**abc**');
        // …but in onaction mode a content edit must NOT emit messageChange (else a
        // comment editor would post to the server on every keystroke/toolbar click).
        expect(host.emitted).toEqual([]);

        // Ctrl+Enter (send) is the single commit that emits + updates the model.
        el.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })
        );
        fixture.detectChanges();
        await fixture.whenStable();

        expect(host.emitted).toContain('**abc**');
        expect(host.editor().message()).toBe('**abc**');
    });

    it('list toolbar inserts the marker on the caret line, not the last text line, when the caret is on a trailing empty line', async () => {
        await initFixture();
        const el = editorEl(fixture);
        // "AAA" followed by an empty trailing line (browser's <div><br></div>).
        // EditorText.serialize() trims the trailing newlines; the caret sits past that trimmed
        // length. The marker must still land on the empty line the caret is on.
        el.innerHTML = 'AAA<div><br></div>';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        placeCaretAtEnd(el);

        host.editor().onUnorderedList();
        fixture.detectChanges();
        await fixture.whenStable();

        const out = EditorText.serialize(el);
        // Bug behavior would prepend the marker onto the "AAA" line ("- AAA…").
        expect(out.startsWith('- ')).toBe(false);
        expect(out.split('\n')[0]).toBe('AAA');
        expect(out.split('\n').at(-1)).toBe('- ');
    });

    it('hydrate effect does not disturb caret when the same value is re-pushed', async () => {
        host.mode = 'edit';
        host.message = 'hello world';
        await initFixture();

        const el = editorEl(fixture);
        // Place caret at a mid-text position (offset 5 = between "hello" and " world").
        el.focus();
        const textNode = el.firstChild as Text;
        const midOffset = 5;
        const range = document.createRange();
        range.setStart(textNode, midOffset);
        range.collapse(true);
        const sel = window.getSelection()!;
        sel.removeAllRanges();
        sel.addRange(range);

        // Push the SAME value back through the model input — this must not re-render.
        host.message = 'hello world';
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        // Caret must still be at linear offset 5.
        const { start, end } = EditorSelection.getLinearSelection(el);
        expect(start).toBe(midOffset);
        expect(end).toBe(midOffset);
    });

    // Helper: make a minimal User fixture.
    function makeUser(idUser: number, name: string): User {
        return { idUser, name, email: '', colorAvatarBg: '#ccc' };
    }

    // Helper: place caret at a given linear offset inside the contenteditable.
    function placeCaretAtLinear(el: HTMLElement, offset: number): void {
        EditorSelection.setLinearSelection(el, offset, offset);
    }

    it('typing "@ja" filters candidates and selecting via Enter inserts a chip token', async () => {
        host.mentionCandidates = [makeUser(1, 'Jan'), makeUser(2, 'Petra')];
        await initFixture();

        const el = editorEl(fixture);
        // Set editor content to "@ja" and place caret at end (linear offset 3).
        el.textContent = '@ja';
        placeCaretAtLinear(el, 3);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        // Overlay should show only "Jan" (matches "ja"), not "Petra".
        const items = fixture.nativeElement.querySelectorAll('.mention-picker__item');
        expect(items.length).toBe(1);
        expect(items[0].textContent).toContain('Jan');

        // Press Enter to select.
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        // DOM must contain a real .mention-chip element, NOT plain text "@[Jan](user:1)".
        const chips = el.querySelectorAll('.mention-chip');
        expect(chips.length).toBe(1);
        expect(chips[0].textContent).toBe('@Jan');

        // Serialized editor content must be chip token + trailing space. In the
        // default 'onaction' mode a mention pick is an edit, not a send, so it does
        // NOT propagate to message()/messageChange — the token lives in the editor's
        // serialized DOM until the user actually sends.
        expect(EditorText.serialize(el)).toBe('@[Jan](user:1) ');

        // A mention pick is an edit, not a send — nothing was emitted.
        expect(host.emitted).toEqual([]);
    });

    it('Enter is NOT swallowed when @query has zero matching candidates (picker hidden)', async () => {
        host.mentionCandidates = [makeUser(1, 'Jan'), makeUser(2, 'Petra')];
        // Use onchange mode so typing propagates immediately and we can detect send separately.
        host.change = 'onaction';
        await initFixture();

        const el = editorEl(fixture);
        // Type "@zzz" — no candidates match "zzz".
        el.textContent = '@zzz';
        placeCaretAtLinear(el, 4);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        // Picker must be hidden (zero items).
        const items = fixture.nativeElement.querySelectorAll('.mention-picker__item');
        expect(items.length).toBe(0);

        // Ctrl+Enter must reach onSend (not be swallowed by picker logic).
        // Observable proof: _onChange is called (it triggers the registered CVA change
        // callback). We verify by checking that the dispatched event WAS preventDefault'd,
        // because onSendShortcut calls evt.preventDefault() — so if it fired, it was prevented.
        const enterEvt = new KeyboardEvent('keydown', {
            key: 'Enter',
            ctrlKey: true,
            bubbles: true,
            cancelable: true
        });
        el.dispatchEvent(enterEvt);
        fixture.detectChanges();
        await fixture.whenStable();

        // onSendShortcut calls evt.preventDefault(); if it was NOT swallowed by the picker
        // guard, the event reached that path and was prevented.
        expect(enterEvt.defaultPrevented).toBe(true);
    });

    it('does not suggest a disabled user', async () => {
        host.mentionCandidates = [makeUser(1, 'Jan'), { ...makeUser(2, 'Janko'), isActive: false }];
        await initFixture();

        const el = editorEl(fixture);
        el.textContent = '@Jan';
        placeCaretAtLinear(el, 4);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        const items = fixture.nativeElement.querySelectorAll('.mention-picker__item');
        expect(items.length).toBe(1);
        expect(items[0].textContent).toContain('Jan');
        expect(items[0].textContent).not.toContain('Janko');
    });

    it('plain Enter is NOT swallowed when @query has zero matching candidates', async () => {
        host.mentionCandidates = [makeUser(1, 'Jan')];
        await initFixture();

        const el = editorEl(fixture);
        // Type "@zzz" — no candidates match.
        el.textContent = '@zzz';
        placeCaretAtLinear(el, 4);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        // Picker must be hidden.
        const items = fixture.nativeElement.querySelectorAll('.mention-picker__item');
        expect(items.length).toBe(0);

        // Dispatch plain Enter with defaultPrevented tracking.
        const enterEvt = new KeyboardEvent('keydown', {
            key: 'Enter',
            bubbles: true,
            cancelable: true
        });
        el.dispatchEvent(enterEvt);
        fixture.detectChanges();

        // Plain Enter must NOT be prevented by picker logic when zero candidates.
        expect(enterEvt.defaultPrevented).toBe(false);
    });

    it('prefix safety: selecting "Janko" inserts user:2, not user:1', async () => {
        host.mentionCandidates = [makeUser(1, 'Jan'), makeUser(2, 'Janko')];
        await initFixture();

        const el = editorEl(fixture);
        // Type "@Janko" — both "Jan" and "Janko" match, but activeIndex will be 0 = "Jan" first.
        // We navigate down once to get to "Janko" (index 1).
        el.textContent = '@Janko';
        placeCaretAtLinear(el, 6);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        // Both match "janko" contains "jan", but only "Janko" contains "Janko" exactly.
        // Actually "Jan".includes("Janko") = false, "Janko".includes("Janko") = true.
        const items = fixture.nativeElement.querySelectorAll('.mention-picker__item');
        // Only "Janko" matches the query "Janko" (case-insensitive: "janko".includes("janko") = true,
        // "jan".includes("janko") = false).
        expect(items.length).toBe(1);
        expect(items[0].textContent).toContain('Janko');

        // Select via Enter (activeIndex = 0 = Janko since it's the only one).
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        // Serialized editor content carries the picked user's token (a mention pick
        // does not propagate to message() in the default 'onaction' mode).
        const msg = EditorText.serialize(el);
        expect(msg).toContain('user:2');
        expect(msg).not.toContain('user:1');
    });

    it('@-picker does NOT open when @ follows a literal ) in plain text', async () => {
        // "foo)@jan" — the ')' immediately precedes '@' but is plain text, not a chip.
        // EditorChip.atMentionBoundary() must reject this position so the picker stays closed.
        host.mentionCandidates = [makeUser(1, 'Jan')];
        await initFixture();

        const el = editorEl(fixture);
        // Insert "foo)@ja" as a single text node so the '@' is preceded by ')'.
        el.textContent = 'foo)@ja';
        placeCaretAtLinear(el, 7);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        // The picker must NOT be visible — zero items.
        const items = fixture.nativeElement.querySelectorAll('.mention-picker__item');
        expect(items.length).toBe(0);
    });

    it('plain Enter inserts a newline (does not send); Ctrl+Enter sends', async () => {
        await initFixture();
        const el = editorEl(fixture);
        el.textContent = 'line1';
        placeCaretAtEnd(el);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        const before = host.emitted.length;
        // Plain Enter must NOT send.
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        fixture.detectChanges();
        expect(host.emitted.length).toBe(before);

        // Simulate the browser-inserted newline + typed text and EditorText.serialize.
        el.appendChild(document.createElement('br'));
        el.appendChild(document.createTextNode('line2'));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        expect(EditorText.serialize(el)).toBe('line1\nline2');

        // Ctrl+Enter sends the multi-line value.
        el.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: 'Enter',
                ctrlKey: true,
                bubbles: true
            })
        );
        fixture.detectChanges();
        await fixture.whenStable();
        expect(host.emitted).toContain('line1\nline2');
    });

    it('Cmd+Enter (metaKey) also sends', async () => {
        await initFixture();
        const el = editorEl(fixture);
        el.textContent = 'hello mac';
        placeCaretAtEnd(el);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        el.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: 'Enter',
                metaKey: true,
                bubbles: true
            })
        );
        fixture.detectChanges();
        await fixture.whenStable();
        expect(host.emitted).toContain('hello mac');
    });

    it('Shift+Enter inserts a newline and does NOT send', async () => {
        await initFixture();
        const el = editorEl(fixture);
        el.textContent = 'before';
        placeCaretAtEnd(el);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        const before = host.emitted.length;
        el.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: 'Enter',
                shiftKey: true,
                bubbles: true,
                cancelable: true
            })
        );
        fixture.detectChanges();
        await fixture.whenStable();
        // No send occurred.
        expect(host.emitted.length).toBe(before);
        // Shift+Enter is NOT prevented — it falls through to the browser default.
        // (We can't assert the newline in jsdom, but we can assert no send + no preventDefault.)
    });

    function typeAt(el: HTMLDivElement, text: string, caret: number): void {
        el.focus();
        el.textContent = text;
        EditorSelection.setLinearSelection(el, caret, caret);
        el.dispatchEvent(new Event('input', { bubbles: true }));
    }

    it('replaces an ascii shortcut with its emoji once the terminating space is typed', async () => {
        await initFixture();
        const el = editorEl(fixture);
        typeAt(el, 'hi :) ', 6);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(EditorText.serialize(el)).toBe('hi 😄 ');
        expect(EditorSelection.getLinearSelection(el).start).toBe('hi 😄 '.length);
    });

    it('replaces at the caret, leaving the rest of the line untouched', async () => {
        await initFixture();
        const el = editorEl(fixture);
        typeAt(el, 'hi :) there', 6);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(EditorText.serialize(el)).toBe('hi 😄 there');
    });

    it('leaves code-shaped colon patterns verbatim', async () => {
        await initFixture();
        const el = editorEl(fixture);
        typeAt(el, 'const x = {a:P} ', 16);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(EditorText.serialize(el)).toBe('const x = {a:P} ');
    });

    it('does not replace before the terminating space is typed', async () => {
        await initFixture();
        const el = editorEl(fixture);
        typeAt(el, 'hi :)', 5);
        fixture.detectChanges();
        await fixture.whenStable();

        expect(EditorText.serialize(el)).toBe('hi :)');
    });

    it('undo brings the ascii shortcut back', async () => {
        await initFixture();
        const el = editorEl(fixture);
        typeAt(el, 'hi :) ', 6);
        fixture.detectChanges();
        await fixture.whenStable();
        expect(EditorText.serialize(el)).toBe('hi 😄 ');

        document.execCommand('undo');
        el.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();

        expect(EditorText.serialize(el)).toBe('hi :) ');
    });

    it('sends the converted body, not the ascii shortcut', async () => {
        await initFixture();
        const el = editorEl(fixture);
        typeAt(el, 'ship it :D ', 11);
        fixture.detectChanges();
        await fixture.whenStable();

        el.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })
        );
        fixture.detectChanges();
        await fixture.whenStable();

        expect(host.emitted).toContain('ship it 😄 ');
    });

    describe('emoji picker', () => {
        function emojiGrid(fixture: ComponentFixture<HostComponent>): HTMLElement | null {
            return fixture.nativeElement.querySelector('.emoji-picker__grid');
        }

        function emojiButton(fixture: ComponentFixture<HostComponent>): HTMLElement {
            const picker = fixture.nativeElement.querySelector('.emoji-picker');
            return picker.querySelector('button') as HTMLElement;
        }

        function clickOutside(): void {
            document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        }

        it('opens the grid on toolbar click and closes on click outside', async () => {
            await initFixture();
            expect(emojiGrid(fixture)).toBeNull();

            emojiButton(fixture).click();
            fixture.detectChanges();
            await fixture.whenStable();
            expect(emojiGrid(fixture)).not.toBeNull();

            clickOutside();
            fixture.detectChanges();
            await fixture.whenStable();
            expect(emojiGrid(fixture)).toBeNull();
        });

        it('inserts the emoji at the caret position, not at the end', async () => {
            await initFixture();
            const el = editorEl(fixture);
            el.textContent = 'hello world';
            placeCaretAtLinear(el, 5);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            fixture.detectChanges();

            emojiButton(fixture).click();
            fixture.detectChanges();
            await fixture.whenStable();

            const firstEmoji = fixture.nativeElement.querySelector(
                '.emoji-picker__emoji'
            ) as HTMLElement;
            firstEmoji.dispatchEvent(
                new MouseEvent('mousedown', { bubbles: true, cancelable: true })
            );
            fixture.detectChanges();
            await fixture.whenStable();

            expect(EditorText.serialize(el)).toBe('hello👍 world');

            el.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })
            );
            fixture.detectChanges();
            await fixture.whenStable();
            expect(host.emitted).toContain('hello👍 world');
        });

        it('replaces the current selection with the emoji', async () => {
            await initFixture();
            const el = editorEl(fixture);
            el.textContent = 'hello world';
            el.dispatchEvent(new Event('input', { bubbles: true }));
            fixture.detectChanges();

            EditorSelection.setLinearSelection(el, 0, 5);
            el.focus();

            emojiButton(fixture).click();
            fixture.detectChanges();
            await fixture.whenStable();

            const firstEmoji = fixture.nativeElement.querySelector(
                '.emoji-picker__emoji'
            ) as HTMLElement;
            firstEmoji.dispatchEvent(
                new MouseEvent('mousedown', { bubbles: true, cancelable: true })
            );
            fixture.detectChanges();
            await fixture.whenStable();

            expect(EditorText.serialize(el)).toBe('👍 world');
        });

        it('undo removes the inserted emoji and restores original text', async () => {
            await initFixture();
            const el = editorEl(fixture);
            el.textContent = 'hello world';
            placeCaretAtLinear(el, 5);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            fixture.detectChanges();

            emojiButton(fixture).click();
            fixture.detectChanges();
            await fixture.whenStable();

            const firstEmoji = fixture.nativeElement.querySelector(
                '.emoji-picker__emoji'
            ) as HTMLElement;
            firstEmoji.dispatchEvent(
                new MouseEvent('mousedown', { bubbles: true, cancelable: true })
            );
            fixture.detectChanges();
            await fixture.whenStable();
            expect(EditorText.serialize(el)).toBe('hello👍 world');

            document.execCommand('undo');
            el.dispatchEvent(new Event('input', { bubbles: true }));
            fixture.detectChanges();
            await fixture.whenStable();

            expect(EditorText.serialize(el)).toBe('hello world');
        });
    });
});
