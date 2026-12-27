import { Location } from '@angular/common';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    ElementRef,
    inject,
    Injector,
    OnDestroy,
    signal,
    Signal,
    viewChild,
    WritableSignal
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs/operators';
import { ToastNotificationService } from '../../../core/toast-notification.service';
import { UiSaveState } from '../../../ui/components/save-status/save-status-chip.component';
import { UiViewportService } from '../../../ui/service/ui-viewport.service';
import {
    FROM_OVERVIEW_STATE,
    PROJECT_SETTINGS_SECTIONS
} from '../../constants/project-settings-sections';
import { PanelFollower } from '../../entity/panel-follower';
import {
    ProjectSettingsLink,
    ProjectSettingsPath,
    SummarizedPanel
} from '../../entity/project-settings-section.entity';
import { Project } from '../../model/project.model';
import { ProjectStore } from '../../project.store';
import { AclStore } from '../../store/acl.store';

interface SettingsView {
    isPhone: boolean;
    path: ProjectSettingsPath | null;
}

@Component({
    selector: 'app-project-settings',
    templateUrl: './project-settings.page.html',
    styleUrls: ['./project-settings.page.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProjectSettingsPage implements OnDestroy {
    private readonly projectStore = inject(ProjectStore);
    private readonly toast = inject(ToastNotificationService);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly location = inject(Location);
    private readonly injector = inject(Injector);
    protected readonly aclStore = inject(AclStore);
    protected readonly isPhone = inject(UiViewportService).isPhone;

    protected readonly project = toSignal(this.projectStore.project$);

    private readonly rights: Record<ProjectSettingsPath, Signal<boolean>> = {
        'general': signal(true),
        'states': this.aclStore.canManageState,
        'severities': this.aclStore.canManageSeverity,
        'types': this.aclStore.canManageIssueType,
        'tags': this.aclStore.canManageTag,
        'custom-fields': this.aclStore.canManageCustomField,
        'members': this.aclStore.canReadMembers,
        'git': this.aclStore.canReadGitIntegration,
        'state-changes': this.aclStore.canManageState,
        'skills': this.aclStore.canManageState
    };

    private readonly states = viewChild<SummarizedPanel>('projectState');
    private readonly severities = viewChild<SummarizedPanel>('projectSeverity');
    private readonly types = viewChild<SummarizedPanel>('projectIssueType');
    private readonly tags = viewChild<SummarizedPanel>('projectTag');
    private readonly customFields = viewChild<SummarizedPanel>('projectCustomField');
    private readonly members = viewChild<SummarizedPanel>('projectMembers');
    private readonly git = viewChild<SummarizedPanel>('gitIntegrations');
    private readonly stateMap = viewChild<SummarizedPanel>('stateMap');
    private readonly skillMatrix = viewChild<SummarizedPanel>('skillMatrix');

    private readonly summaries: Record<ProjectSettingsPath, () => string | null | undefined> = {
        'general': () => this.project()?.name,
        'states': () => this.states()?.summary(),
        'severities': () => this.severities()?.summary(),
        'types': () => this.types()?.summary(),
        'tags': () => this.tags()?.summary(),
        'custom-fields': () => this.customFields()?.summary(),
        'members': () => this.members()?.summary(),
        'git': () => this.git()?.summary(),
        'state-changes': () => this.stateMap()?.summary(),
        'skills': () => this.skillMatrix()?.summary()
    };

    protected readonly links = computed<ProjectSettingsLink[]>(() =>
        PROJECT_SETTINGS_SECTIONS.filter(({ path }) => this.rights[path]()).map(section => ({
            ...section,
            summary: this.summaries[section.path]() ?? null
        }))
    );

    private readonly addressPath = toSignal(
        this.router.events.pipe(
            filter(event => event instanceof NavigationEnd),
            map(() => this.readAddress())
        ),
        { initialValue: this.readAddress() }
    );

    /** The section of the address, unless the user has no right to it. */
    private readonly openPath = computed<ProjectSettingsPath | null>(() => {
        const section = PROJECT_SETTINGS_SECTIONS.find(({ path }) => path === this.addressPath());
        return section && this.rights[section.path]() ? section.path : null;
    });

    protected readonly isOverview = computed(() => this.isPhone() && this.openPath() === null);

    private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
    private overviewScroll = 0;
    private shownView?: SettingsView;
    private follower?: PanelFollower;

    /** Auto-save status for the General panel, surfaced as an inline chip. */
    protected readonly generalSaveStatus = signal<UiSaveState>(UiSaveState.Idle);
    protected readonly stateSaveStatus = signal<UiSaveState>(UiSaveState.Idle);
    protected readonly severitySaveStatus = signal<UiSaveState>(UiSaveState.Idle);
    protected readonly issueTypeSaveStatus = signal<UiSaveState>(UiSaveState.Idle);

    public constructor() {
        effect(() => {
            const view = { isPhone: this.isPhone(), path: this.openPath() };
            if (this.scroller()) {
                afterNextRender(() => this.onViewShown(view), { injector: this.injector });
            }
        });
    }

    public ngOnDestroy(): void {
        this.follower?.stop();
    }

    protected isClosed(path: ProjectSettingsPath): boolean {
        return this.isPhone() && this.openPath() !== path;
    }

    protected isAlone(path: ProjectSettingsPath): boolean {
        return this.isPhone() && this.openPath() === path;
    }

    protected onScroll(): void {
        if (this.isOverview()) {
            this.overviewScroll = this.scroller()!.nativeElement.scrollTop;
        }
    }

    protected onBack(): void {
        const state = this.location.getState() as Partial<typeof FROM_OVERVIEW_STATE> | null;
        if (state?.isFromOverview) {
            this.location.back();
            return;
        }
        void this.router.navigate(['.'], { relativeTo: this.route, replaceUrl: true });
    }

    private readAddress(): string | undefined {
        return this.route.snapshot.firstChild?.routeConfig?.path;
    }

    private onViewShown(view: SettingsView): void {
        const scroller = this.scroller()?.nativeElement;
        if (!scroller) {
            return;
        }
        const previous = this.shownView;
        this.shownView = view;
        this.follower?.stop();
        if (!view.isPhone) {
            this.followPanel(scroller, view.path);
            return;
        }
        scroller.scrollTop = view.path ? 0 : this.overviewScroll;
        if (previous?.isPhone && previous.path !== view.path) {
            this.moveFocus(scroller, view.path, previous.path);
        }
    }

    private followPanel(scroller: HTMLElement, path: ProjectSettingsPath | null): void {
        const panel = scroller.querySelector<HTMLElement>(`[data-section="${path}"]`);
        if (panel) {
            this.follower = new PanelFollower(scroller, panel);
        }
    }

    /** Hands the focus to the arrow of an opened section, or to the link of the one just left. */
    private moveFocus(
        scroller: HTMLElement,
        opened: ProjectSettingsPath | null,
        left: ProjectSettingsPath | null
    ): void {
        const target = opened
            ? '[data-testid="settings-back"] button'
            : `[data-testid="settings-link-${left}"]`;
        scroller.querySelector<HTMLElement>(target)?.focus({ preventScroll: true });
    }

    protected onProjectSave(project: Project): void {
        this.persist(project, this.generalSaveStatus);
    }

    protected onStateSave(project: Project): void {
        this.persist(project, this.stateSaveStatus);
    }

    protected onSeveritySave(project: Project): void {
        this.persist(project, this.severitySaveStatus);
    }

    protected onIssueTypeSave(project: Project): void {
        this.persist(project, this.issueTypeSaveStatus);
    }

    protected onDefaultMigrated(project: Project): void {
        this.projectStore.setProject(project);
    }

    private persist(project: Project, status: WritableSignal<UiSaveState>): void {
        status.set(UiSaveState.Saving);
        this.projectStore.update(project).subscribe({
            next: () => status.set(UiSaveState.Saved),
            error: () => {
                status.set(UiSaveState.Error);
                this.toast.showError('PROJECT.SAVE_ERROR');
            }
        });
    }
}
