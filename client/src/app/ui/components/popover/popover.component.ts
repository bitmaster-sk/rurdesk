import { ConfigurableFocusTrap, ConfigurableFocusTrapFactory } from '@angular/cdk/a11y';
import { Overlay, OverlayConfig, OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import {
    ChangeDetectionStrategy,
    Component,
    OnDestroy,
    TemplateRef,
    ViewContainerRef,
    ViewEncapsulation,
    effect,
    inject,
    input,
    output,
    signal,
    untracked,
    viewChild
} from '@angular/core';
import { UiViewportService } from '../../service/ui-viewport.service';
import { UiOverlayPlacement, UiOverlayPosition } from '../../util/ui-overlay-position';
import { UiRestoreFocus } from '../../util/ui-restore-focus';
import { UiSheet } from '../../util/ui-sheet';

/**
 * Content-projecting overlay panel. Toggled imperatively from a parent via a
 * template ref (`#ref`) exposing `toggle`/`show`/`hide`.
 *
 * The projected content is rendered inside a body-level CDK overlay via a
 * `TemplatePortal` over an `<ng-content>`-in-`<ng-template>` (same seam as
 * `ui-select`'s panel). No arrow. On a phone it opens as a bottom sheet that keeps
 * the focus inside and gives it back on close.
 */
@Component({
    selector: 'ui-popover',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    template: `
        <ng-template #tpl>
            <!-- stopPropagation is intentionally NOT here: a nested ui-select's
                 own panel guards its clicks (§3b). This wrapper stays a plain
                 dismissible surface. -->
            @if (isSheet() && dismissable()) {
                <ui-sheet-grab (dismissed)="hide()" />
            }
            <div class="ui-popover" [class]="panelClass()" [attr.tabindex]="isSheet() ? -1 : null">
                <ng-content />
            </div>
        </ng-template>
    `
})
export class UiPopoverComponent implements OnDestroy {
    /** Extra class on both the overlay pane and the inner surface, so existing
     *  content-targeting CSS (e.g. `.notif-overlay-panel .ui-popover`) still hits. */
    public readonly panelClass = input<string>('');
    /** When false, outside clicks / Escape / dragging down do NOT close (parity with a pinned popover). */
    public readonly dismissable = input(true);
    /** `right` opens beside the trigger instead of under it. */
    public readonly placement = input<UiOverlayPlacement>('below');

    /** Anchored only; a sheet has its own limit. */
    public readonly maxHeight = input<number | string | null>(null);
    public readonly growAfterOpen = input(false);

    /** Fires on every close (outside click, Escape, `.hide()`, re-`.toggle()`). */
    public readonly closed = output<void>();

    private readonly overlay = inject(Overlay);
    private readonly vcr = inject(ViewContainerRef);
    private readonly viewport = inject(UiViewportService);
    private readonly focusTrapFactory = inject(ConfigurableFocusTrapFactory);
    private readonly tpl = viewChild.required<TemplateRef<unknown>>('tpl');

    private readonly _isOpen = signal(false);
    public readonly isOpen = this._isOpen.asReadonly();
    /** How the popover opened; it closes when the device turns to the other kind. */
    protected readonly isSheet = signal(false);
    private overlayRef: OverlayRef | null = null;
    private focusTrap: ConfigurableFocusTrap | null = null;
    /** Where focus returns when a sheet closes. */
    private restoreFocusEl: HTMLElement | null = null;
    /** Anchor element; excluded from outside-dismiss so its own toggle handler
     *  (not the CDK outside-click) governs closing — otherwise a click on the
     *  trigger would dismiss here and then immediately re-open via toggle(). */
    private originEl: HTMLElement | null = null;
    /** Extra element also excluded from outside-dismiss. Used by context-menu
     *  openers: the popover anchors to a synthetic point at the cursor, but the
     *  opening right-click's trailing `auxclick`/`pointerup` lands on the row —
     *  which would otherwise read as an outside click and close it on release. */
    private dismissExcludeEl: HTMLElement | null = null;

    /** While set, the `outsidePointerEvents()` handler skips the dismiss check
     *  entirely. Used by context-menu openers to ignore the trailing `auxclick`
     *  of the opening right-click — which targets an ancestor of `dismissExcludeEl`
     *  when the cursor drifts on a firm/slow press. Re-armed by the next
     *  `pointerdown` (a genuine outside click always starts with one). */
    private suppressOutsideDismiss = false;

    /** One-shot `pointerdown` capture listener that clears `suppressOutsideDismiss`.
     *  Stored so `disposeOverlay()` can remove it on close (no listener leak). */
    private clearSuppressListener: (() => void) | null = null;

    private stopFollowingKeyboard: (() => void) | null = null;

    public constructor() {
        effect(() => {
            const isPhone = this.viewport.isPhone();
            untracked(() => {
                if (this.isOpen() && isPhone !== this.isSheet()) {
                    this.hide();
                }
            });
        });
    }

    public ngOnDestroy(): void {
        this.disposeOverlay();
    }

    /** Open anchored to an element (or the event's `currentTarget`), or close if already open. */
    public toggle(target: HTMLElement | Event): void {
        if (this.isOpen()) {
            this.hide();
            return;
        }
        this.show(target);
    }

    /** Open anchored to an element (or the `currentTarget` of an event).
     *  `excludeEl` is an additional element to exclude from outside-dismiss
     *  (e.g. the row a context menu was opened from). */
    public show(
        target: HTMLElement | Event,
        excludeEl?: HTMLElement | null,
        suppressUntilNextPointerDown = false
    ): void {
        if (this.isOpen()) {
            return;
        }
        const origin =
            target instanceof HTMLElement ? target : (target.currentTarget as HTMLElement | null);
        if (!origin) {
            return;
        }
        this.originEl = origin;
        this.dismissExcludeEl = excludeEl ?? null;
        this.restoreFocusEl = UiRestoreFocus.target(excludeEl ?? origin);
        this.isSheet.set(this.viewport.isPhone());

        if (suppressUntilNextPointerDown) {
            this.suppressOutsideDismiss = true;
            const clear = (): void => {
                this.suppressOutsideDismiss = false;
                document.removeEventListener('pointerdown', clear, true);
                this.clearSuppressListener = null;
            };
            this.clearSuppressListener = clear;
            document.addEventListener('pointerdown', clear, true);
        }

        this.overlayRef = this.overlay.create(
            this.isSheet() ? UiSheet.config(this.overlay) : this.anchoredConfig(origin)
        );
        if (this.panelClass()) {
            this.overlayRef.addPanelClass(this.panelClass());
        }
        this.overlayRef.attach(new TemplatePortal(this.tpl(), this.vcr));
        if (this.isSheet()) {
            this.holdFocus(this.overlayRef.overlayElement);
            this.stopFollowingKeyboard = UiSheet.followKeyboard(this.overlayRef);
        }
        this.overlayRef.outsidePointerEvents().subscribe(event => {
            if (this.suppressOutsideDismiss) return;
            const target = event.target as Node | null;
            // A select, date picker or dialog opened above handles its own taps.
            if (this.isInOtherOverlay(target)) return;
            const onOrigin =
                !!target &&
                ((!!this.originEl && this.originEl.contains(target)) ||
                    (!!this.dismissExcludeEl && this.dismissExcludeEl.contains(target)));
            if (this.dismissable() && !onOrigin) {
                this.hide();
            }
        });
        this.overlayRef.keydownEvents().subscribe(event => {
            if (event.key === 'Escape' && this.dismissable()) {
                this.hide();
            }
        });
        this._isOpen.set(true);
    }

    public hide(): void {
        if (!this.overlayRef) {
            return;
        }
        const restoreEl = this.isSheet() && this.hasFocus() ? this.restoreFocusEl : null;
        this.commitFocusedField();
        this.disposeOverlay();
        this._isOpen.set(false);
        restoreEl?.focus();
        this.closed.emit();
    }

    /** Recompute the connected position — call after the projected content
     *  changes size (e.g. a master→detail view swap) so the panel re-anchors
     *  instead of staying placed for the old content. */
    public reposition(): void {
        this.overlayRef?.updatePosition();
    }

    private anchoredConfig(origin: HTMLElement): OverlayConfig {
        return {
            positionStrategy: this.overlay
                .position()
                .flexibleConnectedTo(origin)
                .withViewportMargin(8)
                .withFlexibleDimensions(false)
                .withGrowAfterOpen(this.growAfterOpen())
                .withPush(true)
                .withPositions(UiOverlayPosition.of(this.placement())),
            scrollStrategy: this.overlay.scrollStrategies.reposition(),
            hasBackdrop: false,
            maxHeight: this.maxHeight() ?? undefined
        };
    }

    private isInOtherOverlay(target: Node | null): boolean {
        if (!(target instanceof Element)) return false;
        if (target.classList.contains('cdk-overlay-backdrop')) {
            return target !== this.overlayRef?.backdropElement;
        }
        const pane = target.closest('.cdk-overlay-pane');
        // A drawer stays open beside the popover, so a tap in it is a tap on the page.
        if (!pane || pane.classList.contains('ui-drawer-pane')) return false;
        // The pane that holds the trigger lies under the popover, not above it.
        if (this.originEl && pane.contains(this.originEl)) return false;
        return pane !== this.overlayRef?.overlayElement;
    }

    private holdFocus(pane: HTMLElement): void {
        this.focusTrap = this.focusTrapFactory.create(pane);
        pane.querySelector<HTMLElement>('.ui-popover')?.focus({ preventScroll: true });
    }

    /** A field that commits on blur would lose what was typed: not every browser fires blur
     *  on an element that is taken out of the page while it has the focus. */
    private commitFocusedField(): void {
        const active = document.activeElement;
        if (active instanceof HTMLElement && this.overlayRef?.overlayElement.contains(active)) {
            active.blur();
        }
    }

    /** Whether closing would lose the focus; something opened from the sheet may have taken it. */
    private hasFocus(): boolean {
        const active = document.activeElement;
        return (
            !active ||
            active === document.body ||
            !!this.overlayRef?.overlayElement.contains(active)
        );
    }

    private disposeOverlay(): void {
        this.focusTrap?.destroy();
        this.focusTrap = null;
        if (this.clearSuppressListener) {
            document.removeEventListener('pointerdown', this.clearSuppressListener, true);
            this.clearSuppressListener = null;
        }
        this.suppressOutsideDismiss = false;
        this.stopFollowingKeyboard?.();
        this.stopFollowingKeyboard = null;
        this.overlayRef?.dispose();
        this.overlayRef = null;
        this.originEl = null;
        this.dismissExcludeEl = null;
        this.restoreFocusEl = null;
    }
}
