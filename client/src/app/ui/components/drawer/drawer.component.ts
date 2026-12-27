import { ConfigurableFocusTrap, ConfigurableFocusTrapFactory } from '@angular/cdk/a11y';
import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import {
    ChangeDetectionStrategy,
    Component,
    Injector,
    OnDestroy,
    TemplateRef,
    ViewContainerRef,
    ViewEncapsulation,
    afterNextRender,
    booleanAttribute,
    contentChild,
    effect,
    inject,
    input,
    model,
    output,
    untracked,
    viewChild
} from '@angular/core';
import { UiViewportService } from '../../service/ui-viewport.service';
import { OpenDrawer, UiDrawerRegistry } from './drawer.registry';

let nextDrawerId = 0;

/**
 * Panel on the right over the full height of the window. The page beside it stays usable; on a
 * phone it covers the screen and is modal. Its templates are rendered only while it is open.
 */
@Component({
    selector: 'ui-drawer',
    standalone: false,
    templateUrl: './drawer.component.html',
    // Styles are global (src/app/ui/ui.styles.scss); no styleUrl by design.
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None
})
export class UiDrawerComponent implements OnDestroy, OpenDrawer {
    public readonly visible = model(false);
    public readonly header = input<string>();
    /** Accessible name when there is no `header`. */
    public readonly ariaLabel = input<string>();
    public readonly width = input<string>();
    /** Content without padding. */
    public readonly flush = input(false, { transform: booleanAttribute });

    /** Fires once for every close, also a programmatic one. */
    public readonly closed = output<void>();

    protected readonly isPhone = inject(UiViewportService).isPhone;
    protected readonly titleId = `ui-drawer-title-${nextDrawerId++}`;

    // Without `descendants: false` the templates of a dialog inside the content would match too.
    protected readonly contentTpl = contentChild<TemplateRef<unknown>>('content', {
        descendants: false
    });
    protected readonly footerTpl = contentChild<TemplateRef<unknown>>('footer', {
        descendants: false
    });
    protected readonly headerExtraTpl = contentChild<TemplateRef<unknown>>('headerExtra', {
        descendants: false
    });

    private readonly registry = inject(UiDrawerRegistry);
    private readonly overlay = inject(Overlay);
    private readonly vcr = inject(ViewContainerRef);
    private readonly injector = inject(Injector);
    private readonly focusTrapFactory = inject(ConfigurableFocusTrapFactory);
    private readonly tpl = viewChild.required<TemplateRef<unknown>>('tpl');

    private overlayRef: OverlayRef | null = null;
    private focusTrap: ConfigurableFocusTrap | null = null;
    private returnFocusTo: Element | null = null;

    public constructor() {
        effect(() => {
            const isVisible = this.visible();
            untracked(() => (isVisible ? this.attach() : this.detach()));
        });
        effect(() => {
            const isPhone = this.isPhone();
            untracked(() => this.setModal(isPhone));
        });
    }

    public ngOnDestroy(): void {
        this.dispose();
    }

    public giveWay(): Element | null {
        const active = document.activeElement;
        const returnFocusTo =
            this.hasFocus() || UiDrawerComponent.isFocusNowhere() ? this.returnFocusTo : active;
        this.returnFocusTo = null;
        this.close();
        this.detach();
        return returnFocusTo;
    }

    protected close(): void {
        this.visible.set(false);
    }

    private attach(): void {
        if (this.overlayRef) {
            return;
        }
        this.returnFocusTo = this.registry.open(this);
        this.overlayRef = this.overlay.create({
            positionStrategy: this.overlay.position().global().top('0').right('0'),
            height: '100%',
            panelClass: 'ui-drawer-pane',
            // Escape pressed on the page belongs to the page.
            eventPredicate: () =>
                this.isPhone() || this.hasFocus() || UiDrawerComponent.isFocusNowhere()
        });
        this.overlayRef.attach(new TemplatePortal(this.tpl(), this.vcr));
        this.setModal(this.isPhone());
        this.overlayRef.keydownEvents().subscribe(event => {
            if (event.key === 'Escape' && !event.defaultPrevented) {
                this.close();
            }
        });
        afterNextRender(() => this.focusInitial(), { injector: this.injector });
    }

    private detach(): void {
        if (!this.overlayRef) {
            return;
        }
        this.commitFocusedField();
        this.dispose();
        this.closed.emit();
    }

    private dispose(): void {
        if (!this.overlayRef) {
            return;
        }
        this.registry.release(this);
        this.focusTrap?.destroy();
        this.focusTrap = null;
        this.overlayRef.dispose();
        this.overlayRef = null;
        // The focus is nowhere when it was in the drawer; the page keeps the one it has.
        if (UiDrawerComponent.isFocusNowhere() && this.returnFocusTo instanceof HTMLElement) {
            this.returnFocusTo.focus();
        }
        this.returnFocusTo = null;
    }

    private setModal(isModal: boolean): void {
        if (!this.overlayRef || isModal === !!this.focusTrap) {
            return;
        }
        const { block, noop } = this.overlay.scrollStrategies;
        this.overlayRef.updateScrollStrategy(isModal ? block() : noop());
        this.focusTrap?.destroy();
        this.focusTrap = null;
        if (isModal) {
            const pane = this.overlayRef.overlayElement;
            this.focusTrap = this.focusTrapFactory.create(pane);
            // Something opened above the drawer may have the focus.
            if (!document.activeElement?.closest('.cdk-overlay-container')) {
                pane.querySelector<HTMLElement>('.ui-drawer')?.focus({ preventScroll: true });
            }
        }
    }

    private focusInitial(): void {
        const pane = this.overlayRef?.overlayElement;
        const target =
            pane?.querySelector<HTMLElement>('[cdkFocusInitial]') ??
            pane?.querySelector<HTMLElement>('.ui-drawer');
        target?.focus({ preventScroll: true });
    }

    /** Not every browser fires blur on a field removed with the focus in it, and its value would be lost. */
    private commitFocusedField(): void {
        const active = document.activeElement;
        if (active instanceof HTMLElement && this.hasFocus()) {
            active.blur();
        }
    }

    private hasFocus(): boolean {
        return !!this.overlayRef?.overlayElement.contains(document.activeElement);
    }

    private static isFocusNowhere(): boolean {
        return !document.activeElement || document.activeElement === document.body;
    }
}
