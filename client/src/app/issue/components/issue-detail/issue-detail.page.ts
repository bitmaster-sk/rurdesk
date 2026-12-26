import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    OnDestroy,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild
} from '@angular/core';
import { Track } from 'src/app/shared/tracker/model/track.model';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { concat, of } from 'rxjs';
import { filter, map, shareReplay, switchMap } from 'rxjs/operators';
import { ProjectStore } from 'src/app/project/project.store';
import { BrowserTitleService } from 'src/app/core/browser-title.service';
import { toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ToastNotificationService } from 'src/app/core/toast-notification.service';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { CommandPaletteService } from 'src/app/core/command/command-palette.service';
import { IssueApi } from '../../api/issue.api.service';
import { IssueConverter } from '../../converter/issue.converter';
import { Issue } from '../../model/issue.model';
import { IssueRelationStore } from '../../store/issue-relation.store';
import { SavedViewStore } from 'src/app/project/store/saved-view.store';
import { IssueLastViewStorage } from '../../util/issue-last-view.storage';
import { IssueViewMode } from '../../constants/issue-view-modes.enum';
import { IssueDetailPageParams } from './entity/issue-detail-page-params';
import { AgentRunStore } from 'src/app/agent/store/agent-run.store';
import { LinkScope } from 'src/app/link/service/link-scope.service';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';
import { UiPopoverComponent } from 'src/app/ui/components/popover/popover.component';
import { UiSaveState } from 'src/app/ui/components/save-status/save-status-chip.component';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { IssueInfoSection } from '../../constants/issue-info-section.enum';
import { IssueDetailsRequest } from '../../entity/issue-details-request.entity';
import { IssueInfoComponent } from './components/issue-info/issue-info.component';

interface ListTarget {
    commands: unknown[];
    queryParams: Record<string, unknown> | null;
}

const SECTION_LABELS: Record<IssueInfoSection, string> = {
    [IssueInfoSection.Properties]: 'ISSUE.DETAIL.PROPERTIES',
    [IssueInfoSection.Description]: 'DESCRIPTION',
    [IssueInfoSection.Development]: 'ISSUE.DETAIL.DEVELOPMENT',
    [IssueInfoSection.Related]: 'ISSUE.DETAIL.RELATED'
};

@Component({
    selector: 'app-issue-detail',
    templateUrl: './issue-detail.page.html',
    styleUrls: ['./issue-detail.page.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false,
    providers: [AgentRunStore, LinkScope, IssueRelationStore]
})
export class IssueDetailPage implements OnDestroy {
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly issueApi = inject(IssueApi);
    private readonly projectStore = inject(ProjectStore);
    private readonly notice = inject(NoticeService);
    private readonly savedViewStore = inject(SavedViewStore);
    private readonly toast = inject(ToastNotificationService);
    private readonly browserTitle = inject(BrowserTitleService);
    private readonly commandPalette = inject(CommandPaletteService);
    private lastIdProject: number | null = null;

    public readonly agentRunStore = inject(AgentRunStore);
    public readonly project = toSignal(this.projectStore.project$);
    private readonly linkScope = inject(LinkScope);
    private readonly relationStore = inject(IssueRelationStore);

    public readonly splitPaneStorageKey = 'rurdesk.issueDetail.split';

    public readonly pendingDeleteIssue = signal<Issue | null>(null);
    public readonly pendingTrack = signal<Track | null>(null);

    private readonly params$ = this.route.paramMap.pipe(
        map(params => this.toIssueDetailPageParams(params)),
        filter((params): params is IssueDetailPageParams => params !== null)
    );

    // Load the issue once, then patch it live from SubjectIssue notices that
    // target this issue (agent PR link / phase→state mirror / merge poller).
    // The notice carries the full issue, so we swap it in directly — no refetch.
    public readonly issue$ = this.params$.pipe(
        switchMap(params =>
            this.issueApi.loadOne$(params.idProject, params.idIssuePublic).pipe(
                switchMap(initial =>
                    concat(
                        of(initial),
                        this.notice.issue$.pipe(
                            filter(n => n.payload?.idIssue === initial.idIssue),
                            map(n => IssueConverter.toIssue(n.payload))
                        )
                    )
                )
            )
        ),
        shareReplay({ bufferSize: 1, refCount: true })
    );

    private readonly issue = toSignal(this.issue$);

    protected readonly isPhone = inject(UiViewportService).isPhone;

    // The form owns what the head of the page shows: the task as last saved, the lists of
    // its project and the actions. On a phone it lives in the Details sheet, open or not.
    private readonly info = viewChild(IssueInfoComponent);
    private readonly detailsSheet = viewChild<UiPopoverComponent>('detailsSheet');
    private readonly detailsBody = viewChild<ElementRef<HTMLElement>>('detailsBody');

    // Turning the phone makes a new form; fed the task as loaded, it would send stale fields
    // back with the next edit when the notice of its own save was lost.
    private readonly savedIssue = signal<Issue | null>(null);
    protected readonly formIssue = computed(() => {
        const loaded = this.issue() ?? null;
        const saved = this.savedIssue();
        const isSavedNewer =
            !!loaded &&
            !!saved &&
            saved.idIssue === loaded.idIssue &&
            IssueDetailPage.changedAt(saved) > IssueDetailPage.changedAt(loaded);
        return isSavedNewer ? saved : loaded;
    });

    /** The number of the task in the address, known before the task is loaded. */
    protected readonly idIssuePublicOfRoute = toSignal(
        this.params$.pipe(map(params => params.idIssuePublic)),
        { initialValue: null }
    );

    protected readonly shownIssue = computed(
        () => this.info()?.currentIssue() ?? this.issue() ?? null
    );
    protected readonly phoneActions = computed<UiMenuItem[]>(() => this.info()?.actions() ?? []);
    protected readonly phoneSaveStatus = computed(
        () => this.info()?.saveStatus() ?? UiSaveState.Idle
    );
    protected readonly states = computed(() => this.info()?.states() ?? []);
    protected readonly severities = computed(() => this.info()?.severities() ?? []);
    protected readonly issueTypes = computed(() => this.info()?.issueTypes() ?? []);
    protected readonly usersMap = computed(() => this.info()?.usersMap() ?? new Map());

    protected readonly section = signal<IssueInfoSection>(IssueInfoSection.Properties);
    protected readonly sectionLabels = SECTION_LABELS;
    protected readonly segments = computed<IssueInfoSection[]>(() => [
        IssueInfoSection.Properties,
        IssueInfoSection.Description,
        ...(this.info()?.hasDevelopment() ? [IssueInfoSection.Development] : []),
        IssueInfoSection.Related
    ]);

    protected readonly backTarget = computed<ListTarget | null>(() => {
        const idProject = this.project()?.idProject;
        return idProject ? this.listTarget(idProject) : null;
    });

    // issue$ re-emits a new object for the SAME issue on every SubjectIssue
    // notice (PR link, phase→state mirror). Track the loaded issue id so the
    // agent run is fetched only when the issue identity actually changes —
    // otherwise redundant refetches race with and clobber the live
    // notice-driven run state, making the panel/timeline flicker or vanish.
    private lastLoadedIdIssue: number | null = null;

    public constructor() {
        effect(() => this.linkScope.idProject.set(this.project()?.idProject ?? null));

        effect(() => {
            const issue = this.issue();
            const project = this.project();
            if (!issue || !project?.idProject) {
                return;
            }
            if (issue.idIssue === this.lastLoadedIdIssue) {
                return;
            }
            this.lastLoadedIdIssue = issue.idIssue;
            this.pendingTrack.set(null);
            this.relationStore.open(project.idProject, issue.idIssuePublic);
            this.agentRunStore.loadForIssue(project.idProject, issue.idIssuePublic, issue.idIssue);
        });

        this.effectBrowserTabTitle();

        effect(() => {
            this.idIssuePublicOfRoute();
            untracked(() => this.detailsSheet()?.hide());
        });

        effect(() => {
            const current = this.info()?.currentIssue() ?? null;
            if (current) {
                this.savedIssue.set(current);
            }
        });

        // Unlinking the PR of a task without a run takes the Development section away.
        effect(() => {
            const segments = this.segments();
            untracked(() => {
                if (!segments.includes(this.section())) {
                    this.section.set(IssueInfoSection.Properties);
                }
            });
        });

        // Feed the open issue into the palette so `>` actions target it contextually.
        this.issue$.pipe(takeUntilDestroyed()).subscribe(issue => {
            this.lastIdProject = issue.idProject ?? null;
            this.commandPalette.setContext({ idProject: issue.idProject ?? null, issue });
        });
    }

    public ngOnDestroy(): void {
        // Stop `>` actions targeting a left issue; the layout nulls idProject if the whole
        // project is being left (children destroy before the layout).
        this.browserTitle.setDefault();
        this.commandPalette.setContext({ idProject: this.lastIdProject, issue: null });
    }

    private effectBrowserTabTitle(): void {
        // Keep the browser tab title in sync with the open issue. The number
        // is first so it survives truncation in narrow tabs; the title is
        // truncated in the helper so long names stay readable in history.
        effect(() => {
            const issue = this.issue();
            if (!issue) {
                return;
            }
            this.browserTitle.setIssueTitle(issue);
        });
    }

    protected onDetailsRequested(request: IssueDetailsRequest): void {
        this.onSectionChosen(request.section);
        this.detailsSheet()?.show(request.origin);
    }

    protected onSectionChosen(section: IssueInfoSection): void {
        // The fields of the section being left are destroyed; one being edited commits first.
        const active = document.activeElement;
        if (active instanceof HTMLElement && this.detailsBody()?.nativeElement.contains(active)) {
            active.blur();
        }
        this.section.set(section);
        this.detailsBody()?.nativeElement.scrollTo({ top: 0 });
    }

    public onTrackAdded(track: Track): void {
        this.pendingTrack.set(track);
    }

    /** The split changes the task and adds subtasks; the server may not echo it to this client. */
    protected onSplitAccepted(issue: Issue): void {
        this.issueApi
            .loadOne$(issue.idProject, issue.idIssuePublic)
            .subscribe(split => this.notice.emitIssue(split));
    }

    public onDeleteRequested(issue: Issue): void {
        this.pendingDeleteIssue.set(issue);
    }

    public onDeleteConfirmed(): void {
        const issue = this.pendingDeleteIssue();
        this.pendingDeleteIssue.set(null);
        if (!issue) {
            return;
        }
        this.issueApi.delete$(issue.idProject, issue.idIssuePublic).subscribe({
            next: () => {
                this.toast.showSuccess('ISSUE.DELETE.SUCCESS');
                const target = this.listTarget(issue.idProject);
                void this.router.navigate(target.commands, {
                    queryParams: target.queryParams ?? undefined
                });
            },
            error: () => {
                this.toast.showError('ISSUE.DELETE.FAILED');
            }
        });
    }

    private static changedAt(issue: Issue): number {
        return issue.updateAt ? new Date(issue.updateAt).getTime() : 0;
    }

    /** Where the tasks were left: the last view, with the saved view that was applied. */
    private listTarget(idProject: number): ListTarget {
        const lastView = IssueLastViewStorage.load(idProject) ?? IssueViewMode.TABLE;
        const idSavedView = this.savedViewStore.idAppliedView();
        return {
            commands: ['/project', idProject, 'issue', 'view', lastView],
            queryParams: idSavedView !== null ? { view: idSavedView } : null
        };
    }

    private toIssueDetailPageParams(params: ParamMap): IssueDetailPageParams | null {
        if (!params.get('idProject') || !params.get('idIssuePublic')) {
            return null;
        }
        return {
            idProject: Number(params.get('idProject')),
            idIssuePublic: Number(params.get('idIssuePublic'))
        };
    }
}
