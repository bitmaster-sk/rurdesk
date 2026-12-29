import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { UiDateRangeValue } from '../components/date-range-select/date-range-select.component';
import { CdkDragDrop, CdkDragEnd, moveItemInArray } from '@angular/cdk/drag-drop';
import { UiTableSortEvent } from '../components/table/table-sort.directive';
import { UiToastService } from '../service/ui-toast.service';
import { UiMessageStack } from '../entity/ui-message-stack.entity';
import { UiToastSeverity } from '../entity/ui-toast.entity';
import { UiBadgeSeverity } from '../components/badge/badge.component';
import { UiMenuItem } from '../components/menu/menu-item.model';
import { UiMessageSeverity } from '../components/message/message.component';
import { UiTagSeverity } from '../components/tag/tag.component';
import { UiDaySelectFormat } from '../components/day-select/day-select-label';
import { UiHoverCard } from '../service/ui-hover-card.service';
import { UiViewportService } from '../service/ui-viewport.service';
import { AgentState } from '../../agent/constants/agent-state.enum';
import { AgentWorkView } from '../../agent/entity/agent-work.entity';
import { UiGalleryHoverCardComponent } from './ui-gallery-hover-card.component';

type ButtonSeverity = 'primary' | 'secondary' | 'danger' | 'success' | 'info' | 'warn';
type ButtonVariant = 'filled' | 'outlined' | 'text';
interface GalleryMenuItem extends UiMenuItem {
    tablerIcon?: string;
}

/** Dev-only showcase of every `ui-*` primitive and its variants. */
@Component({
    selector: 'ui-gallery-page',
    standalone: false,
    templateUrl: './ui-gallery.page.html',
    styleUrl: './ui-gallery.page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class UiGalleryPage {
    protected readonly tagSeverities: UiTagSeverity[] = [
        'primary',
        'secondary',
        'success',
        'info',
        'warn',
        'danger',
        'contrast'
    ];

    protected readonly messageSeverities: UiMessageSeverity[] = [
        'info',
        'success',
        'warn',
        'danger'
    ];

    /** Control size-scale showcase rows (small / default / large). */
    protected readonly sizeScaleRows: { label: string; size: 'small' | 'large' | undefined }[] = [
        { label: 'small (26px)', size: 'small' },
        { label: 'default (32px)', size: undefined },
        { label: 'large (40px)', size: 'large' }
    ];

    protected readonly buttonSeverities: ButtonSeverity[] = [
        'primary',
        'secondary',
        'danger',
        'success',
        'info',
        'warn'
    ];

    protected readonly buttonVariants: ButtonVariant[] = ['filled', 'outlined', 'text'];

    protected readonly badgeSeverities: UiBadgeSeverity[] = [
        'primary',
        'secondary',
        'success',
        'info',
        'warn',
        'danger',
        'contrast'
    ];

    protected readonly meterValues = [0, 40, 79, 80, 100, 130];

    // agent atoms demo data
    protected readonly AgentState = AgentState;
    protected readonly agentStates = Object.values(AgentState);
    protected readonly agentStages: AgentWorkView['stages'] = [
        { stage: 'pickup', status: 'done' },
        { stage: 'brainstorming', status: 'skipped' },
        { stage: 'design', status: 'failed' },
        { stage: 'implementation_plan', status: 'awaiting_approval' },
        { stage: 'implementation', status: 'active' },
        { stage: 'release_notes', status: 'pending' }
    ];
    protected readonly agentBudgets: { spent: number | null; cap: number | null }[] = [
        { spent: 1.24, cap: null },
        { spent: 1.24, cap: 5 },
        { spent: 4.2, cap: 5 },
        { spent: 2100, cap: 2000 },
        { spent: null, cap: 5 }
    ];
    protected readonly agentRows: {
        name: string;
        state: AgentState;
        work: AgentWorkView | null;
    }[] = [
        {
            name: 'Release Bot',
            state: AgentState.Working,
            work: {
                number: 48,
                title: 'Rewrite the whole notification delivery pipeline',
                link: '/ui',
                stages: this.agentStages,
                stage: 'implementation',
                elapsedMs: 12 * 60_000,
                runningSince: new Date().toISOString(),
                isStale: true,
                reason: null
            }
        },
        {
            name: 'Ada',
            state: AgentState.Waiting,
            work: {
                number: null,
                title: 'Release notes 1.4',
                link: null,
                state: AgentState.Waiting,
                stages: this.agentStages.slice(0, 4),
                stage: 'implementation_plan',
                elapsedMs: 2 * 3_600_000 + 5 * 60_000,
                runningSince: null,
                reason: 'AGENT.WORK.REASON.ANSWER',
                hint: 'AGENT.WORK.HINT.ANSWER',
                agent: 'Ada'
            }
        },
        {
            name: 'Grace',
            state: AgentState.Waiting,
            work: {
                number: 52,
                title: 'Export invoices to PDF',
                link: '/ui',
                project: 'Customer portal',
                state: AgentState.Waiting,
                stages: [],
                stage: 'design',
                elapsedMs: null,
                runningSince: null,
                reason: null
            }
        },
        { name: 'Idle agent', state: AgentState.Idle, work: null }
    ];

    // select / multiselect / listbox demo data
    protected readonly selectOptions = [
        { label: 'Alpha', value: 'a' },
        { label: 'Beta', value: 'b' },
        { label: 'Gamma — a deliberately long option label', value: 'c' },
        { label: 'Delta', value: 'd' }
    ];
    protected selectValue: string | null = 'b';
    protected selectClearValue: string | null = 'a';
    protected selectFilterValue: string | null = null;
    protected selectSmallValue: string | null = null;
    protected selectDisabledValue: string | null = 'a';

    protected readonly colorOptions = [
        { label: 'Low', value: 1, color: '#22c55e' },
        { label: 'Medium', value: 2, color: '#f59e0b' },
        { label: 'High', value: 3, color: '#ef4444' }
    ];
    protected colorValue: number | null = 2;

    protected swatchValue = '#22c55e';

    protected multiValue: string[] = ['a', 'c'];

    protected readonly listboxOptions = [
        { name: 'Ann' },
        { name: 'Bob' },
        { name: 'Cara' },
        { name: 'Dan' }
    ];
    protected lastPicked = '—';

    protected onListboxPick(option: { name: string }): void {
        this.lastPicked = option.name;
    }

    // popover demo state
    protected lastPopoverAction = '—';

    // menu demo data
    protected lastMenuAction = '—';
    protected readonly menuFlat: UiMenuItem[] = [
        { label: 'Rename', command: () => (this.lastMenuAction = 'Rename') },
        { label: 'Duplicate', command: () => (this.lastMenuAction = 'Duplicate') },
        { label: 'Archive', command: () => (this.lastMenuAction = 'Archive') }
    ];
    protected readonly menuGrouped: UiMenuItem[] = [
        {
            label: 'Projects',
            items: [
                { label: 'Alpha', icon: 'messages', badge: '3', routerLink: ['/ui'] },
                { label: 'Beta', icon: 'messages', routerLink: ['/ui'] }
            ]
        },
        { label: 'Teams (empty)', items: [] },
        {
            label: 'Direct',
            items: [{ label: 'Cara', icon: 'user', badge: '12', routerLink: ['/ui'] }]
        }
    ];
    protected readonly menuTemplate: GalleryMenuItem[] = [
        { label: 'My page', tablerIcon: 'user', routerLink: ['/ui'] },
        { label: 'Settings', tablerIcon: 'settings', routerLink: ['/ui'] },
        { separator: true },
        { label: 'Logout', tablerIcon: 'logout', routerLink: ['/ui'] }
    ];

    // checkbox / toggle / choice demo data
    protected checkboxOff = false;
    protected checkboxOn = true;

    protected toggleOff = false;
    protected toggleOn = true;

    protected toggleButtonOff = false;
    protected toggleButtonOn = true;

    protected readonly choiceOptions = [
        { label: 'List', value: 'list' },
        { label: 'Board', value: 'board' },
        { label: 'Calendar', value: 'calendar' }
    ];
    protected choiceValue: string | null = 'board';
    protected choiceEmptyValue: string | null = 'list';
    protected choiceIconValue: string | null = 'board';

    // datepicker demo data
    protected dateValue: Date | null = new Date(2026, 6, 3);
    protected datetimeValue: Date | null = new Date(2026, 6, 3, 14, 30);
    protected rangeValue: Date[] | null = null;
    protected inlineValue: Date | null = new Date(2026, 6, 3);
    protected readonly today = new Date();

    // date-range-select demo data
    protected readonly dateRangePresets = [
        { label: 'Last 7 days', value: '7d' },
        { label: 'Last 30 days', value: '30d' },
        { label: 'Last 90 days', value: '90d' }
    ];
    protected dateRangeValue: UiDateRangeValue | null = null;

    // day-select demo data
    protected readonly UiDaySelectFormat = UiDaySelectFormat;
    protected daySelectShortValue: Date | null = new Date();
    protected daySelectLongValue: Date | null = new Date();

    // dialog demo state
    protected dialogBasicOpen = false;
    protected dialogNoHeaderOpen = false;
    protected dialogLockedOpen = false;
    protected dialogDismissableOpen = false;
    protected lastDialogAction = '—';
    protected lightboxOpen = false;
    protected lightboxIndex = 0;
    protected readonly lightboxImages = ['#3b82f6', '#10b981', '#f59e0b'].map(
        (fill, index) =>
            `data:image/svg+xml,${encodeURIComponent(
                `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="${fill}"/><text x="320" y="215" font-size="64" text-anchor="middle" fill="white">${index + 1}</text></svg>`
            )}`
    );

    protected onLightboxStep(delta: number): void {
        const count = this.lightboxImages.length;
        this.lightboxIndex = (this.lightboxIndex + delta + count) % count;
    }

    // message stack and drawer demo
    protected readonly messages: UiMessageStack[] = [
        {
            id: 'paused',
            severity: 'info',
            title: 'Nightly automation is paused.',
            text: 'It starts again on Monday.'
        },
        {
            id: 'budget',
            severity: 'warn',
            title: 'Budget is at 90 %.',
            text: 'Runs stop when it is used up.',
            action: { label: 'Review budget', link: '/ui', fragment: 'budget' }
        },
        {
            id: 'runner',
            severity: 'danger',
            title: 'Runner is offline.',
            text: 'Three runs wait for it.',
            action: { label: 'Retry', run: () => this.showToast('info') }
        }
    ];
    protected readonly isDrawerOpen = signal(false);
    protected readonly isFlushDrawerOpen = signal(false);
    protected readonly drawerParagraphs = Array.from({ length: 30 }, (_, i) => i + 1);

    // toast demo
    private readonly toastService = inject(UiToastService);
    protected showToast(severity: UiToastSeverity): void {
        // Real default life (error 4000, else 3000) so pause/progress are observable
        // during manual QA — the 60000 override belongs only in browser specs.
        this.toastService.show({
            severity,
            detail: `This is a sample ${severity} toast message.`,
            life: severity === 'error' ? 4000 : 3000
        });
    }
    protected showToastWithAction(): void {
        this.toastService.show({
            severity: 'info',
            detail: 'Task moved under "Backend".',
            life: 30000,
            action: {
                label: 'Undo',
                run: () =>
                    this.toastService.show({
                        severity: 'success',
                        detail: 'Move undone.',
                        life: 3000
                    })
            }
        });
    }

    // hover card demo
    private readonly hoverCard = inject(UiHoverCard);
    protected onHoverCardEnter(event: PointerEvent): void {
        this.hoverCard.show(event.currentTarget as HTMLElement, UiGalleryHoverCardComponent, ref =>
            ref.setInput('text', 'Opens after a short rest and stays while the pointer is on it.')
        );
    }
    protected onHoverCardLeave(event: PointerEvent): void {
        this.hoverCard.hide(event.currentTarget as HTMLElement);
    }

    // table demo data
    protected readonly tableRows = [
        { id: 1, name: 'Alpha', role: 'owner', count: 4 },
        { id: 2, name: 'Bravo', role: 'member', count: 11 },
        { id: 3, name: 'Charlie', role: 'viewer', count: 2 }
    ];
    /** Long list to show sticky header + scroll. */
    protected readonly scrollRows = Array.from({ length: 30 }, (_, i) => ({
        id: i + 1,
        name: `Row ${i + 1}`,
        value: (i * 7) % 100
    }));
    protected lastSort = '—';
    protected onGallerySort(evt: UiTableSortEvent): void {
        this.lastSort = `${evt.sortField} ${evt.sortOrder > 0 ? 'asc' : 'desc'}`;
    }

    // table reorder demo (CDK)
    protected readonly isPhone = inject(UiViewportService).isPhone;
    /** Longer than a phone screen, so scrolling with a finger over the rows can be tried too. */
    protected reorderRows = Array.from({ length: 20 }, (_, i) => ({
        id: i + 1,
        label: i === 2 ? 'Waiting for the customer to confirm the change' : `Stage ${i + 1}`,
        owner: `Team ${(i % 4) + 1}`
    }));
    protected onGalleryReorder(evt: CdkDragDrop<unknown[]>): void {
        moveItemInArray(this.reorderRows, evt.previousIndex, evt.currentIndex);
    }
    protected onGalleryRowPointerDown(event: PointerEvent): void {
        this.setGalleryRowWidths(event.currentTarget as HTMLElement, true);
    }
    protected onGalleryRowPointerUp(event: PointerEvent): void {
        this.setGalleryRowWidths(event.currentTarget as HTMLElement, false);
    }
    protected onGalleryDragEnded(event: CdkDragEnd): void {
        this.setGalleryRowWidths(event.source.element.nativeElement, false);
    }
    private setGalleryRowWidths(row: HTMLElement, snapshot: boolean): void {
        for (const cell of Array.from(row.children)) {
            const el = cell as HTMLElement;
            el.style.width = snapshot ? `${el.offsetWidth}px` : '';
        }
    }
}
