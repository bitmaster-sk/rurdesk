import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
    IconBold,
    IconCode,
    IconDeviceFloppy,
    IconItalic,
    IconList,
    IconListNumbers,
    IconMoodSmile,
    IconPaperclip,
    IconSend,
    IconStrikethrough,
    IconX,
    provideTablerIcons
} from '@tabler/icons-angular';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { AttachmentScope } from 'src/app/shared/attachment/entity/attachment-scope.entity';
// The button's styles are global and not loaded by the test setup.
import 'src/app/ui/components/button/button.styles.scss';
import en from 'src/assets/i18n/en.json';
import 'src/tailwind.css';
import { MessageModule } from '../../message.module';

@Component({
    standalone: false,
    template: `
        <app-message-editor
            [attachmentScope]="scope()"
            [sendLabel]="isEdit() ? 'Save' : undefined"
            [disableCancelButton]="!isEdit()"
            (messageChange)="sent = $event"
        />
    `
})
class HostComponent {
    public readonly scope = signal<AttachmentScope | null>(null);
    public readonly isEdit = signal(false);
    public sent = '';
}

const TOKENS: Record<string, string> = {
    '--ui-button-sm-height': '28px',
    '--ui-button-sm-padding-x': '7px',
    '--ui-button-sm-padding-y': '7px',
    '--ui-space-s': '3.5px',
    '--ui-space': '7px'
};

describe('MessageEditorComponent on a phone', () => {
    let fixture: ComponentFixture<HostComponent>;
    let element: HTMLElement;

    beforeEach(async () => {
        for (const [name, value] of Object.entries(TOKENS)) {
            document.documentElement.style.setProperty(name, value);
        }
        // From styles.scss, which the test setup does not load.
        const style = document.createElement('style');
        style.id = 'icon-styles';
        style.textContent = 'tabler-icon { display: inline-flex; }';
        document.head.append(style);
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [MessageModule, NoopAnimationsModule, TranslateModule.forRoot()],
            providers: [
                provideTablerIcons({
                    IconBold,
                    IconCode,
                    IconDeviceFloppy,
                    IconItalic,
                    IconList,
                    IconListNumbers,
                    IconMoodSmile,
                    IconPaperclip,
                    IconSend,
                    IconStrikethrough,
                    IconX
                })
            ]
        }).compileComponents();
        // Raw keys are wider than the labels and do not wrap.
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    afterEach(async () => {
        document.getElementById('icon-styles')?.remove();
        for (const name of Object.keys(TOKENS)) {
            document.documentElement.style.removeProperty(name);
        }
        fixture.destroy();
        await page.viewport(1280, 800);
    });

    async function render(width: number, isEdit = false): Promise<void> {
        await page.viewport(width, 844);
        fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.scope.set({ idSpace: 1 });
        fixture.componentInstance.isEdit.set(isEdit);
        element = fixture.nativeElement as HTMLElement;
        element.style.cssText = 'display: block; padding: 0 7px; font-size: 14px';
        fixture.detectChanges();
        await fixture.whenStable();
    }

    function boxes(selector: string): DOMRect[] {
        return [...element.querySelectorAll(selector)].map(e => e.getBoundingClientRect());
    }

    function box(selector: string): DOMRect {
        return boxes(selector)[0];
    }

    function iconButton(icon: string): HTMLElement {
        return element
            .querySelector<HTMLElement>(`tabler-icon[icon="${icon}"]`)!
            .closest('button')!;
    }

    function expectInside(inner: DOMRect, outer: DOMRect): void {
        expect(inner.left).toBeGreaterThanOrEqual(outer.left);
        expect(inner.right).toBeLessThanOrEqual(outer.right);
    }

    it.each([320, 390, 768])('has one row of large buttons at %i px', async width => {
        await render(width);
        const buttons = boxes('.editor-toolbar .ui-button');

        expect(buttons).toHaveLength(9);
        for (const button of buttons) {
            expect(button.height).toBeGreaterThanOrEqual(44);
            expect(button.width).toBeGreaterThanOrEqual(32);
            expect(button.top).toBe(buttons[0].top);
            expectInside(button, box('.editor-wrapper'));
        }
        for (const icon of boxes('.editor-toolbar tabler-icon, .editor-toolbar svg')) {
            expect(icon.width).toBe(20);
            expect(icon.height).toBe(20);
        }
    });

    it.each([false, true])(
        'wraps the buttons of a narrow editor instead of squeezing them, edit: %s',
        async isEdit => {
            await render(390, isEdit);
            element.style.width = '165px';
            element.style.boxSizing = 'border-box';

            for (const button of boxes('.editor-toolbar .ui-button')) {
                expect(button.width).toBeGreaterThanOrEqual(30);
                expect(button.height).toBeGreaterThanOrEqual(44);
                expectInside(button, box('.editor-wrapper'));
            }
        }
    );

    it('shows two lines of larger text', async () => {
        await render(390);
        const input = element.querySelector('.editor__content')!;
        input.innerHTML = 'one<br>two';

        expect(getComputedStyle(input).fontSize).toBe('16px');
        const height = input.getBoundingClientRect().height;
        input.innerHTML = '';
        expect(input.getBoundingClientRect().height).toBe(height);
    });

    it('stays compact beyond a phone', async () => {
        await render(769);

        for (const button of boxes('.editor-toolbar .ui-button')) {
            expect(button.height).toBe(28);
        }
        expect(getComputedStyle(element.querySelector('.editor__content')!).fontSize).toBe('14px');
        expect(box('.editor-toolbar svg').width).toBe(14);
    });

    it('puts Save and Cancel below the formatting', async () => {
        await render(320, true);
        const format = box('.ui-button-group .ui-button');
        const actions = boxes('.editor-toolbar__actions .ui-button');

        expect(actions).toHaveLength(2);
        for (const action of actions) {
            expect(action.top).toBeGreaterThanOrEqual(format.bottom);
            expect(action.height).toBeGreaterThanOrEqual(44);
            expectInside(action, box('.editor-wrapper'));
        }
        expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
    });

    it.each([320, 390])('keeps the emoji inside the editor at %i px', async width => {
        await render(width);
        iconButton('mood-smile').click();
        fixture.detectChanges();

        expectInside(box('.emoji-picker__grid'), box('.editor-wrapper'));
        expect(box('.emoji-picker__grid').bottom).toBeLessThanOrEqual(box('.editor-toolbar').top);
        const grid = element.querySelector('.emoji-picker__grid')!;
        expect(grid.scrollWidth).toBeLessThanOrEqual(grid.clientWidth);
        for (const emoji of boxes('.emoji-picker__emoji')) {
            expect(emoji.height).toBeGreaterThanOrEqual(44);
        }
    });

    it.each([320, 390])(
        'keeps the languages of a code block inside the editor at %i px',
        async width => {
            await render(width);
            iconButton('code').click();
            fixture.detectChanges();
            const languages = boxes('.code-block-options .ui-button');

            expectInside(box('.code-block-options'), box('.editor-wrapper'));
            expect(languages).toHaveLength(11);
            for (const language of languages) {
                expect(language.height).toBeGreaterThanOrEqual(44);
                expectInside(language, box('.code-block-options'));
            }
        }
    );
});
