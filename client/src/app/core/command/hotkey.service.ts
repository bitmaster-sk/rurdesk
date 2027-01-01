import { Injectable, inject } from '@angular/core';
import { KeyboardResolver } from './keyboard-resolver';
import { HotkeyAction } from './command.model';
import { CommandPaletteService } from './command-palette.service';

export interface ListNavigationHandler {
    move(delta: 1 | -1): void;
    moveAcross?(delta: 1 | -1): void;
}

export interface ListSelectionHandler {
    extend?(delta: 1 | -1): void;
    toggle?(): void;
    toggleAll?(): void;
    edit(): boolean;
    clear(): boolean;
}

export interface ProjectPickerHandler {
    open(): void;
}

export interface RailToggleHandler {
    toggle(): void;
}

const BLOCKING_OVERLAY =
    '[aria-modal="true"], .cdk-overlay-container .ui-popover, .cdk-overlay-container .ui-menu, .cdk-overlay-container .ui-drawer';

@Injectable({ providedIn: 'root' })
export class HotkeyService {
    private readonly palette = inject(CommandPaletteService);
    private started = false;
    private listHandler: ListNavigationHandler | null = null;
    private selectionHandler: ListSelectionHandler | null = null;
    private projectPicker: ProjectPickerHandler | null = null;
    private railToggle: RailToggleHandler | null = null;

    public registerListHandler(handler: ListNavigationHandler | null): void {
        this.listHandler = handler;
    }

    public registerSelectionHandler(handler: ListSelectionHandler | null): void {
        this.selectionHandler = handler;
    }

    public registerProjectPicker(handler: ProjectPickerHandler | null): void {
        this.projectPicker = handler;
    }

    public registerRailToggle(handler: RailToggleHandler | null): void {
        this.railToggle = handler;
    }

    public start(): void {
        if (this.started) return;
        this.started = true;
        document.addEventListener('keydown', e => this.onKeydown(e));
    }

    private onKeydown(event: KeyboardEvent): void {
        const action = KeyboardResolver.resolveHotkey(event, {
            paletteOpen: this.palette.isOpen(),
            helpOpen: this.palette.isHelpOpen()
        });
        if (action.type === 'none') return; // common case: nothing to do
        const isListAction =
            action.type === 'list-move' ||
            action.type === 'list-move-across' ||
            HotkeyService.isSelectionAction(action);
        if (HotkeyService.isSelectionAction(action) && !this.selectionHandler) return;
        if (isListAction && (HotkeyService.isOverlayOpen() || HotkeyService.isTaken(event))) return;

        switch (action.type) {
            case 'open':
                event.preventDefault();
                this.palette.open(action.mode === 'navigation' ? '/' : '');
                break;
            case 'close':
                event.preventDefault();
                this.palette.close();
                break;
            case 'help':
                event.preventDefault();
                this.palette.openHelp();
                break;
            case 'project-picker':
                if (this.projectPicker && !HotkeyService.isOverlayOpen()) {
                    event.preventDefault();
                    this.projectPicker.open();
                }
                break;
            case 'toggle-rail':
                if (this.railToggle && !HotkeyService.isOverlayOpen()) {
                    event.preventDefault();
                    this.railToggle.toggle();
                }
                break;
            case 'list-move':
                if (this.listHandler) {
                    event.preventDefault();
                    this.listHandler.move(action.delta);
                }
                break;
            case 'list-move-across':
                if (this.listHandler?.moveAcross) {
                    event.preventDefault();
                    this.listHandler.moveAcross(action.delta);
                }
                break;
            default:
                this.runSelection(action, event);
        }
    }

    public static isOverlayOpen(): boolean {
        return document.querySelector(BLOCKING_OVERLAY) !== null;
    }

    /** Another element handled the key, or an open select searches by it. */
    private static isTaken(event: KeyboardEvent): boolean {
        return (
            event.defaultPrevented ||
            (event.target instanceof Element &&
                event.target.closest('[role="combobox"][aria-expanded="true"]') !== null)
        );
    }

    private static isSelectionAction(action: HotkeyAction): boolean {
        return (
            action.type === 'list-extend' ||
            action.type === 'list-toggle' ||
            action.type === 'list-toggle-all' ||
            action.type === 'list-edit' ||
            action.type === 'list-clear'
        );
    }

    private runSelection(action: HotkeyAction, event: KeyboardEvent): void {
        const handler = this.selectionHandler;
        if (!handler) return;
        let handled = false;
        switch (action.type) {
            case 'list-extend':
                handled = !!handler.extend;
                handler.extend?.(action.delta);
                break;
            case 'list-toggle':
                handled = !!handler.toggle;
                handler.toggle?.();
                break;
            case 'list-toggle-all':
                handled = !!handler.toggleAll;
                handler.toggleAll?.();
                break;
            case 'list-edit':
                handled = handler.edit();
                break;
            case 'list-clear':
                handled = handler.clear();
                break;
        }
        if (handled) event.preventDefault();
    }
}
