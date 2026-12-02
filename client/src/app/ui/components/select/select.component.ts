import { Overlay, OverlayConfig, OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    OnDestroy,
    TemplateRef,
    ViewContainerRef,
    ViewEncapsulation,
    computed,
    effect,
    contentChild,
    forwardRef,
    inject,
    input,
    output,
    signal,
    untracked,
    viewChild
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import isEqual from 'lodash-es/isEqual';
import { UiOptionNav } from './option-nav';
import { UiViewportService } from '../../service/ui-viewport.service';
import { UiSheet } from '../../util/ui-sheet';
import { UiSelectDock, UiSelectOptionPicked } from './option-picked.event';

import { OptionConverter } from '../../converter/option.converter';

type OptionRecord = Record<string, unknown>;

/**
 * Single-select dropdown, scoped to the features this app uses. A real
 * `ControlValueAccessor` with a CDK-overlay panel (`TemplatePortal`, following
 * `confirm.directive.ts`) over a shared `UiOptionPanel` + `UiOptionNav` engine.
 *
 * Closed trigger reuses the `--ui-input-*` chrome via `.ui-select-trigger`.
 * Escape/keyboard are owned here (the CDK `keydownEvents()` subscription is
 * deliberately NOT used — it would double-fire with the trigger handler).
 */
@Component({
    selector: 'ui-select',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    providers: [
        {
            provide: NG_VALUE_ACCESSOR,
            useExisting: forwardRef(() => UiSelectComponent),
            multi: true
        }
    ],
    templateUrl: './select.component.html'
})
export class UiSelectComponent<T> implements ControlValueAccessor, OnDestroy {
    public readonly options = input.required<readonly T[], readonly T[] | null | undefined>({
        transform: value => value ?? []
    });
    public readonly optionLabel = input<string>();
    public readonly optionValue = input<string>();
    public readonly placeholder = input<string>();
    public readonly filter = input(false);
    public readonly filterPlaceholder = input<string>();
    public readonly showClear = input(false);
    public readonly size = input<'small' | 'large' | undefined>();

    /** Chevron scales with the tier so an empty trigger's height stays under the
     *  text line-box and matches its input at every size (14 / 16 / 18). */
    protected readonly chevronSize = computed(() =>
        this.size() === 'small' ? 14 : this.size() === 'large' ? 18 : 16
    );
    public readonly emptyMessage = input<string>();
    public readonly emptyFilterMessage = input<string>();
    public readonly inputId = input<string>();
    /** Component-level disabled (e.g. project-members `[disabled]="isLastOwner(user)"`).
     *  Combined with the forms `setDisabledState` below into `isDisabled`. */
    public readonly disabled = input(false);

    /** User-driven change only (never on writeValue) — e.g. top-menu navigation.
     *  `value` is the resolved model value (optionValue when set), whose type is
     *  dynamic — hence `unknown` (consumers narrow). */
    public readonly valueChanged = output<{ originalEvent?: Event; value: unknown }>();

    public readonly opened = output<void>();
    public readonly optionPicked = output<UiSelectOptionPicked<T>>();

    private readonly overlay = inject(Overlay);
    private readonly vcr = inject(ViewContainerRef);
    private readonly viewport = inject(UiViewportService);

    private readonly trigger = viewChild.required<ElementRef<HTMLElement>>('trigger');
    private readonly panelTpl = viewChild.required<TemplateRef<unknown>>('panelTpl');
    protected readonly selectedItemTpl =
        contentChild<TemplateRef<{ $implicit: T }>>('selectedItem');
    protected readonly itemTpl = contentChild<TemplateRef<{ $implicit: T }>>('item');
    protected readonly optionActionsTpl =
        contentChild<TemplateRef<{ $implicit: T; openDock: (kind: string) => void }>>(
            'optionActions'
        );
    protected readonly dockTpl =
        contentChild<TemplateRef<{ $implicit: T; kind: string; close: () => void }>>('dock');

    /** CVA model value (resolved option value, i.e. optionValue or whole option). */
    private readonly value = signal<unknown>(null);
    private readonly disabledFromForm = signal(false);
    protected readonly isDisabled = computed(() => this.disabled() || this.disabledFromForm());
    protected readonly isOpen = signal(false);
    /** Opened as a bottom sheet (phone); closes when the device turns. */
    protected readonly isSheet = signal(false);
    protected readonly dockState = signal<UiSelectDock<T> | null>(null);
    protected readonly isDockBelow = signal(false);
    protected readonly dockedMainWidth = signal<number | null>(null);

    /** Stable per-instance id base for ARIA wiring across the overlay boundary. */
    protected readonly baseId = `ui-select-${nextId()}`;

    protected readonly nav = new UiOptionNav<T>(
        this.options,
        option => this.getOptionLabel(option),
        () => this.selectedIndexInVisible()
    );

    protected readonly selectedOption = computed<T | null>(() => {
        const value = this.value();
        return this.options().find(option => isEqual(this.getOptionValue(option), value)) ?? null;
    });

    protected readonly activeDescendantId = computed(() => {
        const index = this.nav.highlightedIndex();
        return this.isOpen() && index >= 0 ? `${this.baseId}_opt_${index}` : null;
    });

    // Stable bound callbacks passed as inputs to the presentational panel.
    protected readonly boundGetOptionLabel = (option: T): string => this.getOptionLabel(option);
    protected readonly boundIsOptionSelected = (option: T): boolean =>
        isEqual(this.getOptionValue(option), this.value());
    protected readonly boundOpenDock = (option: T, kind: string): void =>
        this.openDock(option, kind);
    protected readonly boundCloseDock = (): void => this.closeDock();

    private overlayRef: OverlayRef | null = null;
    private stopFollowingKeyboard: (() => void) | null = null;
    private onChangeFn: (value: unknown) => void = () => {};
    protected onTouched: () => void = () => {};

    public constructor() {
        effect(() => {
            const isPhone = this.viewport.isPhone();
            untracked(() => {
                if (this.isOpen() && isPhone !== this.isSheet()) {
                    this.close(false);
                }
            });
        });
    }

    public ngOnDestroy(): void {
        // Dispose directly (not close(), which refocuses a now-gone trigger): a
        // component destroyed while open would otherwise orphan the CDK overlay
        // pane in the DOM — invisible but pointer-events:auto, eating later clicks.
        this.stopFollowingKeyboard?.();
        this.overlayRef?.dispose();
        this.overlayRef = null;
    }

    // ─── ControlValueAccessor ────────────────────────────────────────────────
    public writeValue(value: unknown): void {
        this.value.set(value ?? null); // store only — label is derived; do NOT emit onChange
    }
    public registerOnChange(fn: (value: unknown) => void): void {
        this.onChangeFn = fn;
    }
    public registerOnTouched(fn: () => void): void {
        this.onTouched = fn;
    }
    public setDisabledState(isDisabled: boolean): void {
        this.disabledFromForm.set(isDisabled);
        if (isDisabled) {
            this.close();
        }
    }

    // ─── Interaction ─────────────────────────────────────────────────────────
    protected onTriggerClick(): void {
        if (this.isDisabled()) {
            return;
        }
        this.isOpen() ? this.close() : this.open();
    }

    protected openDock(option: T, kind: string): void {
        // Measured per call, not a media query: in the right sidebar a side dock
        // overflows off-screen at widths no media query would catch.
        const pane = this.overlayRef?.overlayElement;
        if (pane) {
            const room = document.documentElement.clientWidth - pane.getBoundingClientRect().right;
            this.isDockBelow.set(room < DOCK_MIN_SIDE_WIDTH);
            const main = pane.querySelector<HTMLElement>('.ui-select-panel__main');
            this.dockedMainWidth.set(main?.offsetWidth ?? null);
        }
        this.dockState.set({ option, kind });
    }

    protected closeDock(): void {
        this.dockState.set(null);
        this.isDockBelow.set(false);
        this.dockedMainWidth.set(null);
    }

    public closePanel(): void {
        this.close();
    }

    protected selectOption(option: T, originalEvent?: Event): void {
        const value = this.getOptionValue(option);
        const dock = this.dockState();
        const picked = new UiSelectOptionPicked(
            option,
            value,
            dock,
            dock !== null && isEqual(this.getOptionValue(dock.option), value),
            originalEvent
        );
        this.optionPicked.emit(picked);
        if (picked.isDefaultPrevented) {
            return;
        }
        this.value.set(value);
        this.onChangeFn(value);
        this.valueChanged.emit({ originalEvent, value });
        this.close();
    }

    protected onClear(event: Event): void {
        event.stopPropagation();
        this.value.set(null);
        this.onChangeFn(null);
        this.valueChanged.emit({ originalEvent: event, value: null });
    }

    protected onClearKeydown(event: KeyboardEvent): void {
        if (event.key === 'Enter' || event.key === ' ') {
            event.stopPropagation();
        }
    }

    protected onKeydown(event: KeyboardEvent, fromFilter: boolean): void {
        switch (event.key) {
            case 'ArrowDown':
                event.preventDefault();
                this.isOpen() ? this.nav.moveHighlight(1) : this.open();
                break;
            case 'ArrowUp':
                event.preventDefault();
                this.isOpen() ? this.nav.moveHighlight(-1) : this.open();
                break;
            case 'Home':
                if (this.isOpen()) {
                    event.preventDefault();
                    this.nav.first();
                }
                break;
            case 'End':
                if (this.isOpen()) {
                    event.preventDefault();
                    this.nav.last();
                }
                break;
            case 'Enter':
                event.preventDefault();
                if (this.isOpen()) {
                    this.pickHighlighted(event);
                } else {
                    this.open();
                }
                break;
            case ' ':
                if (!fromFilter) {
                    event.preventDefault();
                    this.isOpen() ? this.pickHighlighted(event) : this.open();
                }
                break;
            case 'Escape':
                // The dock is the innermost layer and closes first, so Escape never
                // dismisses the panel out from under an open dock.
                if (this.dockState()) {
                    event.preventDefault();
                    event.stopPropagation();
                    this.closeDock();
                } else if (this.isOpen()) {
                    event.preventDefault();
                    // Closes only this panel, not a popover or dialog the select sits in.
                    event.stopPropagation();
                    this.close();
                }
                break;
            case 'Tab':
                if (!this.isOpen()) {
                    break;
                }
                if (!event.shiftKey && this.focusHighlightedActions()) {
                    event.preventDefault();
                    break;
                }
                this.close();
                break;
            default:
                if (
                    !fromFilter &&
                    event.key.length === 1 &&
                    !event.ctrlKey &&
                    !event.metaKey &&
                    !event.altKey
                ) {
                    this.nav.typeAhead(event.key);
                }
        }
    }

    private focusHighlightedActions(): boolean {
        const index = this.nav.highlightedIndex();
        if (index < 0) {
            return false;
        }
        const action = this.overlayRef?.overlayElement.querySelector<HTMLElement>(
            `#${this.baseId}_opt_${index} .ui-select-panel__actions button:not([disabled])`
        );
        if (!action) {
            return false;
        }
        action.focus();
        return true;
    }

    protected onPanelKeydown(event: KeyboardEvent): void {
        if (event.defaultPrevented || event.key !== 'Escape') {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (this.dockState()) {
            this.closeDock();
            this.focusHighlightedActions();
        } else {
            this.close();
        }
    }

    private pickHighlighted(event: Event): void {
        const option = this.nav.visibleOptions()[this.nav.highlightedIndex()];
        if (option !== undefined) {
            this.selectOption(option, event);
        }
    }

    protected onSheetDismissed(): void {
        this.close();
    }

    // ─── Overlay ─────────────────────────────────────────────────────────────
    private open(): void {
        if (this.isDisabled() || this.isOpen() || this.overlayRef) {
            return;
        }
        this.isSheet.set(this.viewport.isPhone());
        this.overlayRef = this.overlay.create(
            this.isSheet() ? UiSheet.config(this.overlay) : this.anchoredConfig()
        );
        this.overlayRef.attach(new TemplatePortal(this.panelTpl(), this.vcr));
        // Escape/keyboard is owned by the trigger/filter handlers, NOT
        // overlayRef.keydownEvents() (that would double-fire).
        this.overlayRef.outsidePointerEvents().subscribe(event => {
            // Ignore pointer events on the trigger itself: its own (click) handler
            // toggles open/closed. Without this, the pointerdown closes here and the
            // following click reopens — the select reads as "won't close" (flaky).
            if (this.trigger().nativeElement.contains(event.target as Node)) {
                return;
            }
            // Only a sheet hides the field behind its backdrop, so only there the focus goes back.
            this.close(this.isSheet());
        });
        if (this.isSheet()) {
            this.stopFollowingKeyboard = UiSheet.followKeyboard(this.overlayRef);
        }

        this.isOpen.set(true);
        this.nav.initHighlight();
        this.opened.emit();

        // On a phone the keyboard would cover the options before anyone types.
        if (this.filter() && !this.isSheet()) {
            setTimeout(() => {
                this.overlayRef?.overlayElement
                    .querySelector<HTMLInputElement>('.ui-select-panel__filter')
                    ?.focus();
            });
        }
    }

    private close(restoreFocus = true): void {
        if (!this.overlayRef) {
            return;
        }
        this.stopFollowingKeyboard?.();
        this.stopFollowingKeyboard = null;
        this.overlayRef.dispose();
        this.overlayRef = null;
        this.isOpen.set(false);
        this.closeDock();
        this.nav.reset();
        this.onTouched();
        if (restoreFocus) {
            this.trigger().nativeElement.focus();
        }
    }

    private anchoredConfig(): OverlayConfig {
        const triggerEl = this.trigger().nativeElement;
        return {
            positionStrategy: this.overlay
                .position()
                .flexibleConnectedTo(triggerEl)
                .withFlexibleDimensions(false)
                .withPush(false)
                .withPositions([
                    {
                        originX: 'start',
                        originY: 'bottom',
                        overlayX: 'start',
                        overlayY: 'top',
                        offsetY: 4
                    },
                    {
                        originX: 'start',
                        originY: 'top',
                        overlayX: 'start',
                        overlayY: 'bottom',
                        offsetY: -4
                    }
                ]),
            scrollStrategy: this.overlay.scrollStrategies.reposition(),
            // minWidth (not width): at least as wide as the trigger, but grows to
            // fit longer option labels instead of clipping them to trigger width.
            minWidth: triggerEl.offsetWidth,
            hasBackdrop: false
        };
    }

    // ─── Option resolution ───────────────────────────────────────────────────
    protected getOptionLabel(option: T): string {
        const key = this.optionLabel();
        if (key) {
            return OptionConverter.toLabel((option as OptionRecord)[key]);
        }
        const label = (option as OptionRecord)?.['label'];
        return OptionConverter.toLabel(label ?? option);
    }

    private getOptionValue(option: T): unknown {
        const key = this.optionValue();
        return key ? (option as OptionRecord)[key] : option;
    }

    private selectedIndexInVisible(): number {
        const selected = this.selectedOption();
        if (!selected) {
            return -1;
        }
        return this.nav.visibleOptions().indexOf(selected);
    }
}

/** Below this much free space to the right of the panel, the dock stacks under it. */
const DOCK_MIN_SIDE_WIDTH = 260;

let idCounter = 0;
function nextId(): number {
    return ++idCounter;
}
