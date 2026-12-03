import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    OnDestroy,
    inject,
    input,
    output,
    viewChild
} from '@angular/core';
import { Issue } from '../../../../model/issue.model';
import { IssueSelectionStore } from '../../../../store/issue-selection.store';
import { IssueTableRow } from '../../entity/issue-table-row.entity';

export interface IssueQuickActionsRequest {
    event: MouseEvent;
    issue: Issue;
}

const HOLD_MS = 500;
const HOLD_TOLERANCE_PX = 8;

/** The task table as a list of three-line rows, for a phone. */
@Component({
    selector: 'app-issue-phone-list',
    templateUrl: './issue-phone-list.component.html',
    styleUrls: ['./issue-phone-list.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class IssuePhoneListComponent implements OnDestroy {
    public readonly rows = input.required<IssueTableRow[]>();
    public readonly total = input.required<number>();
    public readonly isLoading = input.required<boolean>();
    public readonly hasLoaded = input.required<boolean>();
    public readonly canLoadMore = input.required<boolean>();
    public readonly isSelecting = input.required<boolean>();
    public readonly isFiltered = input.required<boolean>();
    public readonly pulsedIds = input<ReadonlySet<number>>(new Set());

    public readonly quickActions = output<IssueQuickActionsRequest>();

    private readonly scrollRef = viewChild<ElementRef<HTMLElement>>('scroll');
    /** A tap in selection mode. */
    public readonly toggled = output<Issue>();
    public readonly held = output<Issue>();
    public readonly loadMore = output<void>();
    public readonly resetFilter = output<void>();

    protected readonly selection = inject(IssueSelectionStore);
    protected readonly skeletonRows = [0, 1, 2, 3, 4, 5];

    private readonly thisYear = new Date().getFullYear();
    private hold: { x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;
    private isClickSuppressed = false;
    private lastPointerType = '';

    /** The element that scrolls the rows, absent while loading or empty. */
    public scrollElement(): HTMLElement | undefined {
        return this.scrollRef()?.nativeElement;
    }

    public ngOnDestroy(): void {
        this.cancelHold();
    }

    protected dateFormatOf(date: Date | string): string {
        return new Date(date).getFullYear() === this.thisYear ? 'MMM d' : 'mediumDate';
    }

    protected onLinkClick(event: MouseEvent, issue: Issue): void {
        if (this.isClickSuppressed) {
            this.isClickSuppressed = false;
            event.preventDefault();
            return;
        }
        if (this.isSelecting()) {
            event.preventDefault();
            this.toggled.emit(issue);
        }
    }

    protected onSpace(event: Event, issue: Issue): void {
        if (!this.isSelecting()) return;
        event.preventDefault();
        this.toggled.emit(issue);
    }

    protected onPointerDown(event: PointerEvent, issue: Issue): void {
        this.lastPointerType = event.pointerType;
        this.isClickSuppressed = false;
        if (event.button !== 0 || (event.target as Element).closest('button')) return;
        this.cancelHold();
        this.hold = {
            x: event.clientX,
            y: event.clientY,
            timer: setTimeout(() => {
                this.hold = null;
                this.isClickSuppressed = true;
                navigator.vibrate?.(10);
                this.held.emit(issue);
            }, HOLD_MS)
        };
    }

    protected onPointerMove(event: PointerEvent): void {
        if (
            this.hold &&
            Math.hypot(event.clientX - this.hold.x, event.clientY - this.hold.y) > HOLD_TOLERANCE_PX
        ) {
            this.cancelHold();
        }
    }

    protected cancelHold(): void {
        if (!this.hold) return;
        clearTimeout(this.hold.timer);
        this.hold = null;
    }

    /** A touch hold is the selection gesture; a right click still opens the quick actions. */
    protected onContextMenu(event: MouseEvent, issue: Issue): void {
        event.preventDefault();
        if (this.lastPointerType === 'touch' || this.isSelecting()) return;
        this.quickActions.emit({ event, issue });
    }

    protected onQuickActions(event: MouseEvent, issue: Issue): void {
        this.quickActions.emit({ event, issue });
    }
}
