/** Elements of `root` that reach past its right edge, or scroll sideways themselves. */
export function overflowing(root: HTMLElement): string[] {
    const right = root.getBoundingClientRect().right + 0.5;
    return [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))]
        .filter(element => {
            const box = element.getBoundingClientRect();
            // A select shortens its value inside its own box.
            if (box.width === 0 || element.closest('.sr-only, .ui-select-trigger__value')) {
                return false;
            }
            const scrolls = ['auto', 'scroll'].includes(getComputedStyle(element).overflowX);
            return box.right > right || (scrolls && element.scrollWidth > element.clientWidth);
        })
        .map(element => `${element.tagName.toLowerCase()}.${element.getAttribute('class') ?? ''}`);
}

export function isShown(element: Element | null): boolean {
    return !!element && element.getClientRects().length > 0;
}

/** The cell widths a row keeps after a scroll takes the touch over. */
export function widthsAfterCancel(row: HTMLElement): string[] {
    row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    row.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }));
    return Array.from(row.children)
        .map(cell => (cell as HTMLElement).style.width)
        .filter(Boolean);
}

/** The table rows without the preview of a dragged one. */
export function tableRows(root: HTMLElement): HTMLElement[] {
    return Array.from(root.querySelectorAll<HTMLElement>('tbody tr:not(.cdk-drag-preview)'));
}

/** The visible lines of text in an element. */
export function textLines(element: HTMLElement): string[] {
    return element.innerText
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean);
}

/** Starts dragging a CDK row by its handle and returns the preview; `drop` ends the drag. */
export function dragRow(row: HTMLElement): { preview: HTMLElement; drop: () => void } {
    const handle = row.querySelector('[cdkDragHandle], .drag-handle')!;
    const box = handle.getBoundingClientRect();
    const at = (y: number): MouseEventInit => ({
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: 1,
        detail: 1,
        clientX: box.left + 5,
        clientY: box.top + y
    });
    handle.dispatchEvent(new PointerEvent('pointerdown', at(5)));
    handle.dispatchEvent(new MouseEvent('mousedown', at(5)));
    document.dispatchEvent(new MouseEvent('mousemove', at(15)));
    document.dispatchEvent(new MouseEvent('mousemove', at(20)));
    return {
        preview: document.querySelector<HTMLElement>('.cdk-drag-preview')!,
        drop: () => document.dispatchEvent(new MouseEvent('mouseup', at(20)))
    };
}
