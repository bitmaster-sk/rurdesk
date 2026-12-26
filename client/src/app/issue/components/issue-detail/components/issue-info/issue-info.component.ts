import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    computed,
    effect,
    inject,
    input,
    output,
    signal,
    untracked,
    viewChild
} from '@angular/core';
import { FormBuilder, FormControl, FormGroup, Validators } from '@angular/forms';
import { Subject } from 'rxjs';
import { IssueFormValues, IssueInfoForm } from './entity/issue-info-form.entity';

import { filter, map, switchMap, takeUntil } from 'rxjs/operators';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ElementRef, OnInit } from '@angular/core';
import { MessageEditorComponent } from 'src/app/message/components/message-editor/message-editor.component';
import { Project } from 'src/app/project/model/project.model';
import { User } from 'src/app/auth/model/user.model';
import { AttachmentScope } from 'src/app/shared/attachment/entity/attachment-scope.entity';
import { MessageRecipientType } from 'src/app/message/constant/message-recipient-type.enum';
import { TrackerService } from 'src/app/shared/tracker/tracker.service';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { IssueApi } from '../../../../api/issue.api.service';
import { Issue } from '../../../../model/issue.model';
import { IssueCreateService } from '../../../../service/issue-create.service';
import { Track } from 'src/app/shared/tracker/model/track.model';
import { DurationConverter } from 'src/app/shared/duration/duration.converter';
import { DurationFormatter } from 'src/app/shared/duration/duration.formatter';
import { DurationParser } from 'src/app/shared/duration/duration.parser';
import { DurationValidator } from 'src/app/shared/duration/duration.validator';
import { StateStore } from 'src/app/state/store/state.store';
import { SeverityStore } from 'src/app/severity/store/severity.store';
import { IssueTypeStore } from 'src/app/issue-type/store/issue-type.store';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';
import { PinApi } from 'src/app/pin/api/pin.api.service';
import { PinDestinationType } from 'src/app/pin/constant/pin-destination-type.enum';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { ProjectStore } from 'src/app/project/project.store';
import { MrDiffApi } from 'src/app/issue/api/mr-diff.api.service';
import { GitIntegrationApi } from 'src/app/project/api/git-integration.api.service';
import { AclStore } from 'src/app/project/store/acl.store';
import {
    FileContentLoader,
    GitIntegrationRes,
    MrDiff,
    MrDiffFile,
    MrStatus
} from 'src/app/project/model/git-integration.model';
import { GitHostTerminology } from 'src/app/issue/util/git-host-terminology';
import { GitHostUrl } from 'src/app/issue/util/git-host-file-url';
import { DiffFileLinkBuilder } from 'src/app/shared/components/diff-viewer/diff-viewer.component';
import { AgentRun } from 'src/app/agent/model/agent-run.model';
import { UiSaveState } from 'src/app/ui/components/save-status/save-status-chip.component';
import { CreateTagReq } from 'src/app/tag/model/tag.model';
import { TagStore } from 'src/app/tag/store/tag.store';
import { TagColorService } from 'src/app/tag/service/tag-color.service';
import { IssueInfoSection } from 'src/app/issue/constants/issue-info-section.enum';

@Component({
    selector: 'app-issue-info',
    templateUrl: './issue-info.component.html',
    styleUrls: ['./issue-info.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class IssueInfoComponent implements OnInit {
    private readonly inputTitle = viewChild<ElementRef<HTMLInputElement>>('inputTitle');
    private readonly inputDescription = viewChild<MessageEditorComponent>('inputDescription');
    private readonly createDescription = viewChild<MessageEditorComponent>('createDescription');

    public readonly issue = input<Issue | null>(null);
    public readonly project = input<Project | null>(null);
    public readonly agentRun = input<AgentRun | null>(null);
    /** The one part to show, on a phone; without it the whole form is shown. */
    public readonly section = input<IssueInfoSection | null>(null);
    /** Goes before the id of every field, so two forms can be on one page. */
    public readonly idPrefix = input('');
    public readonly created = output<Issue>();
    public readonly splitRequested = output<Issue>();
    public readonly trackAdded = output<Track>();
    public readonly deleteRequested = output<Issue>();
    public readonly cancelAgentRun = output<void>();
    public readonly continueAgentRun = output<void>();
    public readonly restartAgentRun = output<void>();

    private readonly issueCreate = inject(IssueCreateService);
    private readonly fb = inject(FormBuilder);
    private readonly issueApi = inject(IssueApi);
    private readonly aclStore = inject(AclStore);
    private readonly pinApi = inject(PinApi);
    private readonly authStore = inject(AuthStore);
    private readonly stateStore = inject(StateStore);
    private readonly severityStore = inject(SeverityStore);
    private readonly issueTypeStore = inject(IssueTypeStore);
    private readonly tagStore = inject(TagStore);
    protected readonly tagColor = inject(TagColorService);
    private readonly projectMemberStore = inject(ProjectMemberStore);
    private readonly projectStore = inject(ProjectStore);
    private readonly mrDiffApi = inject(MrDiffApi);
    private readonly gitIntegrationApi = inject(GitIntegrationApi);
    private readonly destroyRef = inject(DestroyRef);
    private readonly notice = inject(NoticeService);
    private readonly trackerService = inject(TrackerService);

    public readonly currentIssue = signal<Issue | null>(null);
    public readonly isNewIssue = computed(() => !this.currentIssue()?.idIssue);

    protected readonly Section = IssueInfoSection;
    protected readonly isPhoneLayout = computed(() => this.section() !== null);
    /** The task has something for the Development section: an agent run or a linked PR. */
    public readonly hasDevelopment = computed(
        () => this.agentRun() !== null || !!this.currentIssue()?.idGitIntegration
    );

    // Auto-save status of the whole issue form, shown in the header.
    public readonly saveStatus = signal<UiSaveState>(UiSaveState.Idle);

    protected readonly canUpdateIssue = computed(() => this.aclStore.canUpdateIssue());
    protected readonly canCreateIssue = computed(() => this.aclStore.canCreateIssue());

    protected readonly isDescriptionUploading = computed(
        () => this.createDescription()?.isUploading() ?? false
    );

    protected readonly descriptionAttachmentScope = computed<AttachmentScope | null>(() => {
        const issue = this.currentIssue();
        if (issue?.idIssue) {
            return {
                idMessageRecipientType: MessageRecipientType.issue,
                idRecipient: issue.idIssue
            };
        }
        const idProject = issue?.idProject ?? this.project()?.idProject;
        return idProject
            ? { idMessageRecipientType: MessageRecipientType.project, idRecipient: idProject }
            : null;
    });

    public currentUserId(): number {
        return this.authStore.getUser().idUser;
    }
    public readonly showInputTitle = signal(false);
    public readonly showInputDescription = signal(false);
    private readonly isDescriptionClosing = signal(false);

    private readonly descriptionMousedownCoords = signal<{ x: number; y: number } | null>(null);
    private readonly descriptionPreviewMoveThreshold = 5;

    // Must stay outside `form`: an invalid required field would make form.valid false,
    // and listenFormChange() would silently stop autosaving every other field.
    private readonly customFieldValues = signal<Record<string, string | number | boolean | null>>(
        {}
    );
    private readonly isMissingRequiredCustomField = signal(false);
    private readonly isCustomFieldEdited = signal(false);

    private readonly isFormValid = signal(false);
    public readonly isCreating = signal(false);
    /** A new task has all it needs to be created. */
    public readonly canCreate = computed(
        () =>
            this.isFormValid() &&
            !this.isMissingRequiredCustomField() &&
            !this.isDescriptionUploading() &&
            !this.isCreating()
    );

    protected readonly isMrLinkPickerOpen = signal(false);
    // PR panel starts closed; the diff is fetched on the first expand.
    protected readonly isPrPanelCollapsed = signal(true);
    protected readonly mrStatus = signal<MrStatus | null>(null);
    protected readonly mrDiff = signal<MrDiff | null>(null);
    protected readonly isMrDiffLoading = signal(false);
    // Git integration of the linked MR; gives the panel the host name and labels.
    protected readonly gitIntegration = signal<GitIntegrationRes | null>(null);
    protected readonly mrTermKey = computed(() =>
        GitHostTerminology.termKey(this.gitIntegration()?.hostType ?? null)
    );
    protected readonly mrLinkTitleKey = computed(() =>
        GitHostTerminology.linkTitleKey(this.gitIntegration()?.hostType ?? null)
    );
    protected readonly mrLink = computed(
        () => this.agentRun()?.prUrl ?? (this.mrStatus()?.webUrl || null)
    );

    // Builds the "open on host" link for each file in the diff. Every file gets
    // the same files-changed URL; null until the MR and integration are known.
    protected readonly mrFileLinkBuilder = computed<DiffFileLinkBuilder | null>(() => {
        const integration = this.gitIntegration();
        const mrId = this.currentIssue()?.mrId;
        if (!integration || !mrId) return null;
        const url = GitHostUrl.buildMrFilesUrl(
            integration.hostType,
            integration.baseUrl,
            integration.repoPath,
            mrId
        );
        return (_file: MrDiffFile) => url;
    });

    protected readonly fileContentLoader = computed<FileContentLoader | null>(() => {
        const issue = this.currentIssue();
        if (!issue?.idGitIntegration || !issue.mrId || !this.gitIntegration()) return null;
        const { idProject, idGitIntegration, mrId } = issue;
        return (path, ref) =>
            this.mrDiffApi.loadFileContent$(idProject, idGitIntegration, mrId, path, ref);
    });

    public readonly states = toSignal(
        this.projectStore.project$.pipe(
            switchMap(project => this.stateStore.statesByProject$(project.idProject))
        ),
        { initialValue: [] }
    );

    public readonly severities = toSignal(
        this.projectStore.project$.pipe(
            switchMap(project => this.severityStore.severitiesByProject$(project.idProject))
        ),
        { initialValue: [] }
    );

    public readonly issueTypes = toSignal(
        this.projectStore.project$.pipe(
            switchMap(project => this.issueTypeStore.issueTypesByProject$(project.idProject))
        ),
        { initialValue: [] }
    );

    public readonly tags = toSignal(
        this.projectStore.project$.pipe(
            switchMap(project => this.tagStore.tagsByProject$(project.idProject))
        ),
        { initialValue: [] }
    );

    protected readonly idProjectOfTags = toSignal(
        this.projectStore.project$.pipe(map(project => project.idProject))
    );

    protected readonly canCreateTag = computed(() => this.aclStore.canManageTag());

    protected readonly defaultTagColor = computed(() => this.tagColor.nextColor(this.tags()));

    public readonly users = toSignal(this.projectMemberStore.users$, { initialValue: [] });

    public readonly usersMap = toSignal(this.projectMemberStore.usersMap$, {
        initialValue: new Map<number, User>()
    });

    /** Resolves a user's display name by id for the issue's create/update stamps. */
    public userName(idUser: number | null | undefined): string | undefined {
        return idUser == null ? undefined : this.usersMap().get(idUser)?.name;
    }

    public readonly actions = computed<UiMenuItem[]>(() => {
        const items: UiMenuItem[] = [];
        if (this.aclStore.canCreateIssue()) {
            items.push(
                {
                    labelKey: 'COMMAND.ACTION.CREATE_ISSUE',
                    icon: 'plus',
                    command: () => {
                        const idProject = this.currentIssue()?.idProject;
                        if (idProject != null) {
                            this.issueCreate.open({ idProject });
                        }
                    }
                },
                {
                    labelKey: 'ISSUE.MENU.CLONE',
                    icon: 'copy',
                    command: () => this.cloneIssue()
                }
            );
        }
        // The PR panel, which holds the link button, is not shown on a phone without development.
        if (this.isPhoneLayout() && !this.hasDevelopment()) {
            items.push({
                labelKey: this.mrLinkTitleKey(),
                icon: 'git-pull-request',
                command: () => this.openMrLinkPicker()
            });
        }
        if (items.length > 0) {
            items.push({ separator: true });
        }
        const actionGroups: UiMenuItem[] = [
            {
                labelKey: 'AI.SINGULAR',
                items: [
                    {
                        labelKey: 'SPLIT.SINGULAR',
                        icon: 'scissors',
                        command: () => {
                            const issue = this.currentIssue();
                            if (issue) {
                                this.splitRequested.emit(issue);
                            }
                        }
                    }
                ]
            },
            {
                labelKey: 'ISSUE.PIN.SINGULAR',
                items: [
                    {
                        labelKey: 'ISSUE.PIN.TO.PROJECT.PAGE',
                        icon: 'pin',
                        command: () => this.onPin(PinDestinationType.PROJECT)
                    },
                    {
                        labelKey: 'ISSUE.PIN.TO.MY.PAGE',
                        icon: 'pin',
                        command: () => this.onPin(PinDestinationType.USER)
                    }
                ]
            }
        ];
        if (this.aclStore.canDeleteIssue()) {
            actionGroups.push({ separator: true });
            actionGroups.push({
                labelKey: 'ISSUE.MENU.DELETE',
                icon: 'trash',
                command: () => {
                    const issue = this.currentIssue();
                    if (issue) {
                        this.deleteRequested.emit(issue);
                    }
                }
            });
        }
        items.push(...actionGroups);
        return items;
    });

    public form: FormGroup<IssueInfoForm> = this.issueToForm();

    private readonly formReset$ = new Subject<void>();

    // What the panel currently shows and what was already requested. Every
    // issue notice swaps in a new issue object, so without these keys the panel
    // would reset and refetch on unrelated edits.
    private gitMrKey: string | null = null;
    private gitIntegrationKey: number | null = null;

    public constructor() {
        this.destroyRef.onDestroy(() => this.formReset$.complete());

        effect(() => {
            const issue = this.issue();
            // Handed back the task it has just saved: the form already shows it, and a new
            // form would drop a value that is being typed.
            if (issue !== null && issue === untracked(this.currentIssue)) {
                return;
            }
            this.currentIssue.set(issue);
            untracked(() => {
                this.form = this.issueToForm();
                this.listenFormChange();
                this.syncMrPanel(issue);
            });
        });

        effect(() => {
            if (this.isDescriptionClosing() && !this.inputDescription()?.isUploading()) {
                this.isDescriptionClosing.set(false);
                this.showInputDescription.set(false);
            }
        });
    }

    public ngOnInit(): void {
        this.listenMrStatusChange();
        this.listenTrackChange();
    }

    private listenTrackChange(): void {
        this.trackerService.tracksChanged$
            .pipe(
                map(() => this.currentIssue()?.idIssue),
                filter((idIssue): idIssue is number => !!idIssue),
                switchMap(idIssue => this.trackerService.loadTracks$({ idIssue })),
                takeUntilDestroyed(this.destroyRef)
            )
            .subscribe(tracks => {
                const tracked = tracks.reduce((sum, track) => sum + (track.tracked ?? 0), 0);
                this.currentIssue.update(issue => (issue ? { ...issue, tracked } : issue));
            });
    }

    // Resets and reloads the PR panel, but only when the issue points at a
    // different MR or integration than what is already shown.
    private syncMrPanel(issue: Issue | null): void {
        const gitMrKey =
            issue?.idGitIntegration && issue.mrId
                ? `${issue.idIssue}:${issue.idGitIntegration}:${issue.mrId}`
                : null;

        if (gitMrKey !== this.gitMrKey) {
            this.gitMrKey = gitMrKey;
            this.mrStatus.set(null);
            this.mrDiff.set(null);
            this.isPrPanelCollapsed.set(true);
            if (issue?.idGitIntegration && issue.mrId) {
                this.loadMrStatus(issue.idGitIntegration, issue.mrId);
            }
        }

        const idGitIntegration = issue?.idGitIntegration ?? null;
        if (idGitIntegration !== this.gitIntegrationKey) {
            this.gitIntegrationKey = idGitIntegration;
            this.gitIntegration.set(null);
            if (issue && idGitIntegration) {
                this.loadGitIntegration(issue.idProject, idGitIntegration);
            }
        }
    }

    private listenMrStatusChange(): void {
        this.notice.mrStatus$
            .pipe(
                filter(n => n.payload.idIssue === this.currentIssue()?.idIssue),
                takeUntilDestroyed(this.destroyRef)
            )
            .subscribe(n => {
                const issue = this.currentIssue();
                if (!issue?.idGitIntegration || !issue.mrId) {
                    return;
                }
                if (
                    n.payload.idGitIntegration !== issue.idGitIntegration ||
                    n.payload.idMr !== issue.mrId
                ) {
                    return;
                }
                const status: MrStatus = {
                    state: n.payload.state as MrStatus['state'],
                    approved: n.payload.approved,
                    ciStatus: n.payload.ciStatus as MrStatus['ciStatus'],
                    webUrl: n.payload.webUrl,
                    headSha: n.payload.headSha
                };
                this.mrStatus.set(status);
            });
    }

    private loadGitIntegration(idProject: number, idGitIntegration: number): void {
        this.gitIntegrationApi.loadOne$(idProject, idGitIntegration).subscribe({
            next: integration => this.gitIntegration.set(integration),
            error: () => this.gitIntegration.set(null)
        });
    }

    public onSave(): void {
        if (this.isNewIssue()) {
            this.create();
            return;
        }
        const issue = this.formToIssue();
        this.saveStatus.set(UiSaveState.Saving);
        this.issueApi
            .update$(issue.idProject, issue.idIssuePublic, this.formToChanges())
            .subscribe({
                next: savedIssue => {
                    this.currentIssue.set(savedIssue);
                    this.refreshFormValues(savedIssue);
                    this.saveStatus.set(UiSaveState.Saved);
                },
                error: () => this.saveStatus.set(UiSaveState.Error)
            });
    }

    private create(): void {
        if (this.isCreating()) {
            return;
        }
        this.isCreating.set(true);
        this.issueApi.insert$(this.formToIssue()).subscribe({
            next: issue => {
                this.isCreating.set(false);
                this.created.emit(issue);
            },
            error: () => this.isCreating.set(false)
        });
    }

    /** The task as it is filled in now. */
    public draft(): Issue {
        return this.formToIssue();
    }

    /** A new task holds something the user wrote or chose. */
    public isDirty(): boolean {
        return this.form.dirty || this.isCustomFieldEdited();
    }

    public onToggleInputTitle(): void {
        this.showInputTitle.update(v => !v);
        if (this.showInputTitle()) {
            setTimeout(() => this.inputTitle()?.nativeElement.focus(), 0);
        }
    }

    public onInputTitleFocusout(): void {
        this.showInputTitle.set(false);
    }

    public onDescriptionPreviewMousedown(event: MouseEvent): void {
        this.descriptionMousedownCoords.set({ x: event.clientX, y: event.clientY });
    }

    public onToggleInputDescription(event?: MouseEvent): void {
        if (event) {
            const control = (event.target as HTMLElement | null)?.closest(
                'a, button, [role="button"]'
            );
            if (control && control !== event.currentTarget) {
                return;
            }
            const start = this.descriptionMousedownCoords();
            const end = { x: event.clientX, y: event.clientY };
            if (start) {
                const dx = Math.abs(end.x - start.x);
                const dy = Math.abs(end.y - start.y);
                if (
                    dx > this.descriptionPreviewMoveThreshold ||
                    dy > this.descriptionPreviewMoveThreshold
                ) {
                    // Dragging to select text — stay in preview mode.
                    return;
                }
            }

            const selection = window.getSelection()?.toString().trim();
            if (selection && selection.length > 0) {
                // Double-click word selection or existing selection — stay in preview mode.
                return;
            }
        }

        this.showInputDescription.update(v => !v);
        if (this.showInputDescription()) {
            setTimeout(() => this.inputDescription()?.focus(), 0);
        }
    }

    protected shows(section: IssueInfoSection): boolean {
        return this.section() === null || this.section() === section;
    }

    protected onDescriptionEdit(): void {
        this.showInputDescription.set(true);
    }

    protected onDescriptionEditCancelled(): void {
        this.showInputDescription.set(false);
    }

    protected onDescriptionSaved(text: string): void {
        this.form.controls.description.setValue(text);
        this.showInputDescription.set(false);
    }

    public onInputDescriptionChange(): void {
        this.isDescriptionClosing.set(true);
    }

    protected onInputDescriptionFocusin(): void {
        this.isDescriptionClosing.set(false);
    }

    protected onCustomFieldValuesChange(
        values: Record<string, string | number | boolean | null>
    ): void {
        this.customFieldValues.set(values);
    }

    protected onCustomFieldEdited(): void {
        this.isCustomFieldEdited.set(true);
    }

    protected onCreateTag(request: CreateTagReq): void {
        this.tagStore.insert$(request).subscribe(created => {
            const control = this.form.controls.idsTag;
            control.setValue([...control.value, created.idTag]);
        });
    }

    protected onCustomFieldsMissingRequired(isMissing: boolean): void {
        this.isMissingRequiredCustomField.set(isMissing);
    }

    public onTrackAdded(track: Track): void {
        this.currentIssue.update(issue =>
            issue ? { ...issue, tracked: (issue.tracked ?? 0) + (track.tracked ?? 0) } : issue
        );
        this.trackAdded.emit(track);
    }

    public onPin(idPinDestinationType: PinDestinationType): void {
        const issue = this.currentIssue();
        if (!issue) {
            return;
        }
        const idPinDestination =
            idPinDestinationType === PinDestinationType.PROJECT
                ? issue.idProject
                : this.authStore.getUser().idUser;
        this.pinApi
            .insert$({
                idPinDestination,
                idPinDestinationType,
                idIssue: issue.idIssue
            })
            .subscribe();
    }

    private cloneIssue(): void {
        const issue = this.currentIssue();
        if (!issue?.idProject) return;
        this.issueCreate.open({ idProject: issue.idProject, cloneSource: issue });
    }

    public openMrLinkPicker(): void {
        this.isMrLinkPickerOpen.set(true);
    }

    protected onMrLinked(result: { idGitIntegration: number; mrId: string } | null): void {
        this.isMrLinkPickerOpen.set(false);
        const issue = this.currentIssue();
        if (!issue) return;
        this.issueApi
            .update$(issue.idProject, issue.idIssuePublic, {
                idGitIntegration: result?.idGitIntegration ?? null,
                mrId: result?.mrId ?? null
            })
            .subscribe(saved => {
                this.currentIssue.set(saved);
                this.syncMrPanel(saved);
            });
    }

    // Syncs the assignee the dock already saved. Must not emit: the form
    // autosaves, so a stale assignedTo would be sent back and un-assign the agent.
    protected onAgentRunCreated(run: AgentRun): void {
        this.assignedToControl.setValue(run.idUserAgent, { emitEvent: false });
        const issue = this.currentIssue();
        if (issue) {
            this.currentIssue.set({ ...issue, assignedTo: run.idUserAgent });
        }
    }

    protected onAssignBackRun(run: AgentRun): void {
        this.assignedToControl.setValue(run.idUserAgent);
    }

    protected onMrLinkCancelled(): void {
        this.isMrLinkPickerOpen.set(false);
    }

    protected onTogglePrPanel(): void {
        const wasCollapsed = this.isPrPanelCollapsed();
        this.isPrPanelCollapsed.set(!wasCollapsed);
        if (!wasCollapsed) return;

        // Load the diff on first expand, not on every issue render.
        const issue = this.currentIssue();
        if (!issue?.idGitIntegration || !issue.mrId || this.mrDiff()) return;
        this.isMrDiffLoading.set(true);
        this.mrDiffApi.load$(issue.idProject, issue.idGitIntegration, issue.mrId).subscribe({
            next: diff => {
                this.mrDiff.set(diff);
                this.isMrDiffLoading.set(false);
            },
            error: () => this.isMrDiffLoading.set(false)
        });
    }

    private loadMrStatus(idGitIntegration: number, mrId: string): void {
        const issue = this.currentIssue();
        if (!issue) return;
        this.mrDiffApi
            .loadStatus$(issue.idProject, idGitIntegration, mrId)
            .subscribe(status => this.mrStatus.set(status));
    }

    public get assignedToControl(): FormControl<number | null> {
        return this.form.controls.assignedTo;
    }

    public get idSeverityControl(): FormControl<number | null> {
        return this.form.controls.idSeverity;
    }

    public get idIssueTypeControl(): FormControl<number | null> {
        return this.form.controls.idIssueType;
    }

    private listenFormChange(): void {
        this.formReset$.next();
        this.isFormValid.set(this.form.valid);
        this.form.statusChanges
            .pipe(takeUntil(this.formReset$))
            .subscribe(() => this.isFormValid.set(this.form.valid));
        this.form.valueChanges
            .pipe(
                filter(() => !this.isNewIssue() && this.form.valid),
                takeUntil(this.formReset$)
            )
            .subscribe(() => this.onSave());
    }

    private refreshFormValues(issue: Issue): void {
        this.form.patchValue(
            {
                estimated: DurationFormatter.durationToString(
                    DurationConverter.secondsToDuration(issue.estimated ?? 0)
                ),
                points: issue.points ?? null
            },
            { emitEvent: false }
        );
    }

    public readonly isSummary = computed(() => this.currentIssue()?.isSummary === true);

    public readonly trackedTotal = computed(() => {
        const tracked = DurationFormatter.durationToString(
            DurationConverter.secondsToDuration(this.currentIssue()?.tracked ?? 0)
        );
        return tracked || (this.isSummary() ? '0h' : '');
    });

    public readonly rollupProgress = computed(() => {
        const issue = this.currentIssue();
        const estimated = issue?.rollupEstimated ?? 0;
        if (!issue?.isSummary || !estimated) return null;
        const percent = Math.round(((issue.rollupTracked ?? 0) / estimated) * 100);
        return {
            tracked: issue.rollupTracked ?? 0,
            estimated,
            percent: Math.min(100, percent),
            overrun: Math.max(0, percent - 100)
        };
    });

    private issueToForm(): FormGroup<IssueInfoForm> {
        const form = this.buildForm();
        if (this.currentIssue()?.isSummary) {
            form.controls.estimated.disable({ emitEvent: false });
            form.controls.scheduledAt.disable({ emitEvent: false });
        }
        return form;
    }

    private buildForm(): FormGroup<IssueInfoForm> {
        const issue = this.currentIssue();
        const project = this.project();
        // The create form is saved by the manual save button bound to form.valid,
        // so its controls commit per keystroke. An edit autosaves on settle, so
        // it keeps 'blur' to avoid a PUT on every keystroke.
        const updateOn: 'blur' | 'change' = this.isNewIssue() ? 'change' : 'blur';
        return this.fb.group<IssueInfoForm>({
            idIssue: this.fb.control<number | null>(issue?.idIssue ?? null),
            idIssuePublic: this.fb.control<number | null>(issue?.idIssuePublic ?? null),
            idProject: this.fb.control<number | null>(issue?.idProject ?? null),
            idState: this.fb.control<number | null>(
                this.isNewIssue() ? (project?.idStateDefault ?? null) : (issue?.idState ?? null)
            ),
            idSeverity: this.fb.control<number | null>(
                this.isNewIssue()
                    ? (project?.idSeverityDefault ?? null)
                    : (issue?.idSeverity ?? null)
            ),
            idIssueType: this.fb.control<number | null>(
                this.isNewIssue()
                    ? (project?.idIssueTypeDefault ?? null)
                    : (issue?.idIssueType ?? null)
            ),
            title: this.fb.control<string | null>(issue?.title ?? null, {
                validators: [Validators.required, Validators.maxLength(100)],
                updateOn
            }),
            description: this.fb.control<string | null>(issue?.description ?? null, {
                validators: [Validators.required],
                updateOn
            }),
            assignedTo: this.fb.control<number | null>(issue?.assignedTo ?? null),
            estimated: this.fb.control<string | null>(
                DurationFormatter.durationToString(
                    DurationConverter.secondsToDuration(issue?.estimated ?? 0)
                ),
                { validators: [DurationValidator.duration], updateOn }
            ),
            points: this.fb.control<number | null>(issue?.points ?? null, {
                validators: [Validators.min(0)],
                updateOn
            }),
            scheduledAt: this.fb.control<Date | null>(issue?.scheduledAt ?? null),
            idsTag: this.fb.nonNullable.control<number[]>(issue?.idsTag ?? [])
        });
    }

    private formToIssue(): Issue {
        const v = this.form.getRawValue();
        const current = this.currentIssue();
        return {
            ...this.formToChanges(),
            idIssue: v.idIssue ?? 0,
            idIssuePublic: v.idIssuePublic ?? 0,
            idProject: v.idProject ?? 0,
            tracked: current?.tracked ?? 0,
            customFields: this.isNewIssue() ? this.customFieldValues() : undefined
        };
    }

    private formToChanges(): IssueFormValues {
        const changes = this.formValues();
        if (!this.currentIssue()?.isSummary) return changes;
        const rest = { ...changes };
        delete rest.estimated;
        delete rest.scheduledAt;
        return rest;
    }

    private formValues(): IssueFormValues {
        const v = this.form.getRawValue();
        return {
            idState: v.idState,
            idSeverity: v.idSeverity,
            idIssueType: v.idIssueType,
            title: v.title ?? '',
            description: v.description ?? '',
            assignedTo: v.assignedTo,
            estimated: DurationConverter.durationToSeconds(
                DurationParser.stringToDuration(v.estimated ?? '')
            ),
            points: v.points ?? null,
            scheduledAt: v.scheduledAt,
            idsTag: v.idsTag.filter(idTag => !this.tagStore.isDeleted(idTag))
        };
    }
}
