import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Injector,
    ViewEncapsulation,
    afterNextRender,
    computed,
    inject,
    input,
    linkedSignal,
    viewChildren
} from '@angular/core';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { UiMessageStack, UiMessageStackSeverity } from '../../entity/ui-message-stack.entity';
import { UiToastService } from '../../service/ui-toast.service';
import { MessageDismissalStore } from './message-dismissal.store';

const UNDO_LIFE_MS = 10_000;

const BY_SEVERITY: readonly UiMessageStackSeverity[] = ['danger', 'warn', 'info'];

/**
 * Exceptions above the content of a page as one block, the most severe first. What does not fit in
 * `max` rows is behind "N more"; a dismissed message stays away until tomorrow, with an Undo in a toast.
 */
@Component({
    selector: 'ui-message-stack',
    standalone: false,
    templateUrl: './message-stack.component.html',
    // Styles are global (src/app/ui/ui.styles.scss); no styleUrl by design.
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None
})
export class UiMessageStackComponent {
    public readonly items = input.required<readonly UiMessageStack[]>();
    /** Keeps the dismissed messages of different stacks apart. */
    public readonly storageKey = input.required<string>();
    /** Accessible name of the region. */
    public readonly label = input.required<string>();
    public readonly max = input(2);

    private readonly dismissals = inject(MessageDismissalStore);
    private readonly toast = inject(UiToastService);
    private readonly i18n = inject(I18nService);
    private readonly injector = inject(Injector);
    private readonly dismissButtons = viewChildren<ElementRef<HTMLButtonElement>>('dismissButton');

    private readonly active = computed(() =>
        this.items()
            .filter(item => !this.dismissals.isDismissed(this.storageKey(), item.id))
            .sort((a, b) => BY_SEVERITY.indexOf(a.severity) - BY_SEVERITY.indexOf(b.severity))
    );
    protected readonly isOverMax = computed(() => this.active().length > this.max());
    /** Collapses whenever the messages start or stop fitting. */
    protected readonly isExpanded = linkedSignal({
        source: this.isOverMax,
        computation: () => false
    });
    protected readonly shown = computed(() =>
        this.isExpanded() ? this.active() : this.active().slice(0, this.max())
    );
    protected readonly hiddenCount = computed(() => this.active().length - this.max());
    /** The colour of the whole block: of its messages when they agree, else the warning one. */
    protected readonly tone = computed<UiMessageStackSeverity>(() => {
        const [first, ...rest] = this.active();
        return rest.every(item => item.severity === first?.severity) && first
            ? first.severity
            : 'warn';
    });

    protected dismiss(item: UiMessageStack, index: number): void {
        const stack = this.storageKey();
        this.dismissals.dismiss(stack, item.id);
        this.toast.show({
            severity: 'info',
            detail: this.i18n.instant('UI.MESSAGE_STACK.DISMISSED'),
            life: UNDO_LIFE_MS,
            action: {
                label: this.i18n.instant('UI.MESSAGE_STACK.UNDO'),
                run: () => this.dismissals.restore(stack, item.id)
            }
        });
        afterNextRender(
            () => {
                const buttons = this.dismissButtons();
                buttons[Math.min(index, buttons.length - 1)]?.nativeElement.focus();
            },
            { injector: this.injector }
        );
    }
}
