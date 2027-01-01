import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { userEvent } from 'vitest/browser';
import { UiModule } from '../../ui/ui.module';
import { HotkeyService } from './hotkey.service';
import { CommandPaletteService } from './command-palette.service';

@Component({
    standalone: false,
    template: `
        <ui-drawer [(visible)]="isOpen" header="Activity" />
    `
})
class DrawerHostComponent {
    public readonly isOpen = signal(true);
}

describe('HotkeyService', () => {
    let open: any, openHelp: any, close: any;
    beforeEach(() => {
        open = vi.fn();
        openHelp = vi.fn();
        close = vi.fn();
        TestBed.configureTestingModule({
            declarations: [DrawerHostComponent],
            imports: [UiModule, TranslateModule.forRoot()],
            providers: [
                HotkeyService,
                {
                    provide: CommandPaletteService,
                    useValue: {
                        open,
                        openHelp,
                        close,
                        isOpen: () => false,
                        isHelpOpen: () => false
                    }
                }
            ]
        });
        TestBed.inject(HotkeyService).start();
    });
    it('opens palette on Cmd+K', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }));
        expect(open).toHaveBeenCalledWith('');
    });
    it('opens navigation on bare /', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '/' }));
        expect(open).toHaveBeenCalledWith('/');
    });
    it('opens help on ?', () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }));
        expect(openHelp).toHaveBeenCalled();
    });
    it('does not fire when typing in an input', () => {
        const i = document.createElement('input');
        document.body.appendChild(i);
        i.focus();
        i.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }));
        expect(open).not.toHaveBeenCalled();
        i.remove();
    });
    it('routes selection keys to the registered selection handler', () => {
        const handler = {
            toggle: vi.fn(),
            edit: vi.fn(() => true),
            clear: vi.fn(() => false)
        };
        TestBed.inject(HotkeyService).registerSelectionHandler(handler);

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
        const edit = new KeyboardEvent('keydown', { key: 'e', cancelable: true });
        document.dispatchEvent(edit);
        const esc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
        document.dispatchEvent(esc);

        expect(handler.toggle).toHaveBeenCalledTimes(1);
        expect(handler.edit).toHaveBeenCalledTimes(1);
        expect(edit.defaultPrevented).toBe(true);
        expect(handler.clear).toHaveBeenCalledTimes(1);
        expect(esc.defaultPrevented).toBe(false);
        TestBed.inject(HotkeyService).registerSelectionHandler(null);
    });

    it('ignores list and selection keys while a dialog or popover is open', () => {
        const service = TestBed.inject(HotkeyService);
        const move = vi.fn();
        const handler = { toggle: vi.fn(), edit: vi.fn(() => true), clear: vi.fn(() => true) };
        service.registerListHandler({ move });
        service.registerSelectionHandler(handler);
        const container = document.createElement('div');
        container.className = 'cdk-overlay-container';
        container.innerHTML = '<div role="dialog" aria-modal="true"></div>';
        document.body.appendChild(container);

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

        expect(move).not.toHaveBeenCalled();
        expect(handler.toggle).not.toHaveBeenCalled();
        expect(handler.clear).not.toHaveBeenCalled();

        container.remove();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
        expect(handler.toggle).toHaveBeenCalled();
        service.registerListHandler(null);
        service.registerSelectionHandler(null);
    });

    it('leaves the list alone when another element already handled the key', () => {
        const service = TestBed.inject(HotkeyService);
        const move = vi.fn();
        service.registerListHandler({ move });
        const element = document.createElement('button');
        document.body.appendChild(element);
        const press = (key: string) =>
            element.dispatchEvent(
                new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
            );
        const handle = (event: Event) => event.preventDefault();

        element.addEventListener('keydown', handle);
        press('ArrowDown');
        expect(move).not.toHaveBeenCalled();

        element.removeEventListener('keydown', handle);
        element.setAttribute('role', 'combobox');
        element.setAttribute('aria-expanded', 'true');
        press('j');
        press('ArrowDown');
        expect(move).not.toHaveBeenCalled();

        element.setAttribute('aria-expanded', 'false');
        press('j');
        expect(move).toHaveBeenCalledWith(1);
        element.remove();
        service.registerListHandler(null);
    });

    it('leaves the list alone while a drawer is open; one Escape closes only the drawer', async () => {
        const service = TestBed.inject(HotkeyService);
        const move = vi.fn();
        const handler = { toggle: vi.fn(), edit: vi.fn(() => true), clear: vi.fn(() => true) };
        service.registerListHandler({ move });
        service.registerSelectionHandler(handler);
        const fixture = TestBed.createComponent(DrawerHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        (document.activeElement as HTMLElement).blur();

        await userEvent.keyboard('jx{Escape}');
        await fixture.whenStable();

        expect(document.querySelector('.ui-drawer')).toBeNull();
        expect(move).not.toHaveBeenCalled();
        expect(handler.toggle).not.toHaveBeenCalled();
        expect(handler.clear).not.toHaveBeenCalled();

        await userEvent.keyboard('jx{Escape}');

        expect(move).toHaveBeenCalled();
        expect(handler.toggle).toHaveBeenCalled();
        expect(handler.clear).toHaveBeenCalled();
        service.registerListHandler(null);
        service.registerSelectionHandler(null);
    });

    it('ignores list keys while the menu of a phone is open', () => {
        const service = TestBed.inject(HotkeyService);
        const clear = vi.fn(() => true);
        service.registerSelectionHandler({ edit: () => true, clear });
        const menu = document.createElement('div');
        menu.setAttribute('aria-modal', 'true');
        document.body.appendChild(menu);

        menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        menu.remove();

        expect(clear).not.toHaveBeenCalled();
        service.registerSelectionHandler(null);
    });

    it('routes left/right to moveAcross only when the list supports it', () => {
        const service = TestBed.inject(HotkeyService);
        const move = vi.fn();
        const moveAcross = vi.fn();
        service.registerListHandler({ move });
        const plain = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true });
        document.dispatchEvent(plain);
        expect(plain.defaultPrevented).toBe(false);

        service.registerListHandler({ move, moveAcross });
        const across = new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true });
        document.dispatchEvent(across);
        expect(moveAcross).toHaveBeenCalledWith(-1);
        expect(across.defaultPrevented).toBe(true);
        service.registerListHandler(null);
    });

    it('opens the registered project picker on p, but not while typing or with an overlay open', () => {
        const service = TestBed.inject(HotkeyService);
        const open = vi.fn();
        service.registerProjectPicker({ open });

        const p = new KeyboardEvent('keydown', { key: 'p', cancelable: true });
        document.dispatchEvent(p);
        expect(open).toHaveBeenCalledTimes(1);
        expect(p.defaultPrevented).toBe(true);

        const input = document.createElement('input');
        document.body.appendChild(input);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', bubbles: true }));
        input.remove();

        const container = document.createElement('div');
        container.className = 'cdk-overlay-container';
        container.innerHTML = '<div class="ui-menu"></div>';
        document.body.appendChild(container);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p' }));
        container.remove();

        expect(open).toHaveBeenCalledTimes(1);
        service.registerProjectPicker(null);
    });

    it('folds the registered side menu on [, but not while typing or with an overlay open', () => {
        const service = TestBed.inject(HotkeyService);
        const toggle = vi.fn();
        service.registerRailToggle({ toggle });

        const bracket = new KeyboardEvent('keydown', { key: '[', cancelable: true });
        document.dispatchEvent(bracket);
        expect(toggle).toHaveBeenCalledTimes(1);
        expect(bracket.defaultPrevented).toBe(true);

        const input = document.createElement('input');
        document.body.appendChild(input);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: '[', bubbles: true }));
        input.remove();

        const container = document.createElement('div');
        container.className = 'cdk-overlay-container';
        container.innerHTML = '<div class="ui-popover"></div>';
        document.body.appendChild(container);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '[' }));
        container.remove();

        expect(toggle).toHaveBeenCalledTimes(1);
        service.registerRailToggle(null);

        const unhandled = new KeyboardEvent('keydown', { key: '[', cancelable: true });
        document.dispatchEvent(unhandled);
        expect(unhandled.defaultPrevented).toBe(false);
    });

    it('leaves p alone when no project picker is on the page', () => {
        const p = new KeyboardEvent('keydown', { key: 'p', cancelable: true });
        document.dispatchEvent(p);
        expect(p.defaultPrevented).toBe(false);
    });
});
