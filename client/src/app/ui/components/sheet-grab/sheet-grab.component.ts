import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    OnDestroy,
    ViewEncapsulation,
    inject,
    output
} from '@angular/core';

const DISMISS_DISTANCE_PX = 80;

/** Drag handle of a bottom sheet: moves the `.ui-sheet-pane` around it with the finger. */
@Component({
    selector: 'ui-sheet-grab',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    template: '',
    host: {
        'class': 'ui-sheet-grab',
        'aria-hidden': 'true',
        '(pointerdown)': 'onPointerDown($event)'
    }
})
export class UiSheetGrabComponent implements OnDestroy {
    /** The sheet was dragged far enough down to close. */
    public readonly dismissed = output<void>();

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private drag: AbortController | null = null;

    public ngOnDestroy(): void {
        this.drag?.abort();
    }

    protected onPointerDown(event: PointerEvent): void {
        const pane = this.host.nativeElement.closest<HTMLElement>('.ui-sheet-pane');
        if (!pane || this.drag || !event.isPrimary || event.button !== 0) {
            return;
        }
        const drag = new AbortController();
        this.drag = drag;
        let distance = 0;
        const end = (isDismissed: boolean): void => {
            drag.abort();
            this.drag = null;
            pane.style.transition = '';
            pane.style.transform = '';
            if (isDismissed) {
                this.dismissed.emit();
            }
        };

        pane.style.transition = 'none';
        // The finger leaves the handle while it drags.
        const options = { signal: drag.signal };
        document.addEventListener(
            'pointermove',
            move => {
                if (move.pointerId === event.pointerId) {
                    distance = Math.max(0, move.clientY - event.clientY);
                    pane.style.transform = `translateY(${distance}px)`;
                }
            },
            options
        );
        document.addEventListener(
            'pointerup',
            up => {
                if (up.pointerId === event.pointerId) {
                    end(distance > DISMISS_DISTANCE_PX);
                }
            },
            options
        );
        document.addEventListener(
            'pointercancel',
            cancel => {
                if (cancel.pointerId === event.pointerId) {
                    end(false);
                }
            },
            options
        );
    }
}
