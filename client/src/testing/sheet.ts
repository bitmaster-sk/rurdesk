import { expect, vi } from 'vitest';

export const sheetPane = (): HTMLElement | null => document.querySelector('.ui-sheet-pane');

export const sheetBackdrop = (): HTMLElement | null => document.querySelector('.ui-sheet-backdrop');

/** The box of the open sheet once it has slid in. */
export async function settledSheet(): Promise<DOMRect> {
    return vi.waitFor(() => {
        expect(sheetPane()!.getAnimations()).toEqual([]);
        return sheetPane()!.getBoundingClientRect();
    });
}

/** Drags the handle of the sheet down by `distance` px without letting go. */
export function dragSheet(distance: number): void {
    const grab = document.querySelector<HTMLElement>('.ui-sheet-grab')!;
    const at = (type: string, clientY: number): PointerEvent =>
        new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1, clientY });
    grab.dispatchEvent(at('pointerdown', 300));
    grab.dispatchEvent(at('pointermove', 300 + distance / 2));
    grab.dispatchEvent(at('pointermove', 300 + distance));
}

export function releaseSheet(type: 'pointerup' | 'pointercancel' = 'pointerup'): void {
    document
        .querySelector('.ui-sheet-grab')!
        .dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerId: 1 }));
}
