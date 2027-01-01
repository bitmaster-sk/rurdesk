import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    OnInit,
    computed,
    effect,
    inject,
    untracked,
    viewChildren
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import isEqual from 'lodash-es/isEqual';
import { distinctUntilChanged, map } from 'rxjs';
import { HotkeyService } from 'src/app/core/command/hotkey.service';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { LivePageStatus } from '../../constants/live-page-status.enum';
import { RunView } from '../../constants/run-list.enum';
import { AgentRunListConverter } from '../../converter/agent-run-list.converter';
import { RunFilterConverter } from '../../converter/run-filter.converter';
import { RunFilter } from '../../entity/run-filter.entity';
import { AgentRunListStore } from '../../store/agent-run-list.store';

@Component({
    selector: 'app-runs',
    templateUrl: './runs.page.html',
    styleUrls: ['./runs.page.scss'],
    providers: [AgentRunListStore],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class RunsPage implements OnInit {
    protected readonly store = inject(AgentRunListStore);
    private readonly projectContext = inject(ProjectContextStore);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly hotkeys = inject(HotkeyService);
    private readonly destroyRef = inject(DestroyRef);

    protected readonly LivePageStatus = LivePageStatus;

    protected readonly views = [
        { view: RunView.Active, label: 'AGENT_OPS.RUNS.VIEW.ACTIVE' },
        { view: RunView.Finished, label: 'AGENT_OPS.RUNS.VIEW.FINISHED' }
    ];

    protected readonly rows = computed(() =>
        AgentRunListConverter.toRows(
            this.store.runs(),
            this.store.users.known(),
            this.projectContext.projects(),
            new Date()
        )
    );

    protected readonly isLimited = computed(() =>
        RunFilterConverter.isLimited(this.store.filter())
    );

    protected readonly emptyText = computed(() => {
        if (this.isLimited()) {
            return 'AGENT_OPS.RUNS.EMPTY.FILTER';
        }
        return this.store.filter().view === RunView.Active
            ? 'AGENT_OPS.RUNS.EMPTY.ACTIVE'
            : 'AGENT_OPS.RUNS.EMPTY.FINISHED';
    });

    private readonly links = viewChildren<ElementRef<HTMLElement>>('runLink');
    /** The run that last had the focus. */
    private idRunSelected: number | null = null;
    /** Where the selected run is, or was before it left the list. */
    private selectedIndex = 0;

    public constructor() {
        effect(() => {
            const ids = this.store.runs().map(run => run.idUserAgent);
            const idFiltered = this.store.filter().idUserAgent;
            untracked(() =>
                this.store.users.loadNames(idFiltered === null ? ids : [...ids, idFiltered])
            );
        });
        effect(() => {
            const index = this.store.runs().findIndex(run => run.idRun === this.idRunSelected);
            if (index >= 0) {
                this.selectedIndex = index;
            }
        });
    }

    public ngOnInit(): void {
        this.store.users.load();
        this.route.queryParamMap
            .pipe(
                map(params => RunFilterConverter.toFilter(params)),
                distinctUntilChanged<RunFilter>(isEqual),
                takeUntilDestroyed(this.destroyRef)
            )
            .subscribe(filter => {
                this.idRunSelected = null;
                this.store.show(filter);
            });
        this.hotkeys.registerListHandler({ move: delta => this.moveSelection(delta) });
        this.destroyRef.onDestroy(() => this.hotkeys.registerListHandler(null));
    }

    protected onViewChange(view: RunView): void {
        this.open({ ...this.store.filter(), view, state: null }, false);
    }

    protected onFilterChange(filter: RunFilter): void {
        this.open(filter, true);
    }

    protected onClearFilter(): void {
        this.onFilterChange(RunFilterConverter.withoutLimits(this.store.filter()));
    }

    protected onSelect(idRun: number, index: number): void {
        this.idRunSelected = idRun;
        this.selectedIndex = index;
    }

    private open(filter: RunFilter, replaceUrl: boolean): void {
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: RunFilterConverter.toParams(filter),
            replaceUrl
        });
    }

    private moveSelection(delta: 1 | -1): void {
        const links = this.links();
        if (links.length === 0) {
            return;
        }
        links[Math.min(links.length - 1, Math.max(0, this.nextIndex(delta)))].nativeElement.focus();
    }

    private nextIndex(delta: 1 | -1): number {
        if (this.idRunSelected === null) {
            return 0;
        }
        const isListed = this.store.runs().some(run => run.idRun === this.idRunSelected);
        // The next run has moved to the place of the one that is gone.
        return !isListed && delta === 1 ? this.selectedIndex : this.selectedIndex + delta;
    }
}
