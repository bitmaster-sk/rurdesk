import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    Signal,
    afterNextRender,
    computed,
    effect,
    inject,
    input,
    signal,
    untracked,
    viewChild
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { Project } from 'src/app/project/model/project.model';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { AclStore } from 'src/app/project/store/acl.store';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { UiToastService } from 'src/app/ui/service/ui-toast.service';
import { RelationKind } from '../../constants/relation-kind.enum';
import { IssueDraftConverter } from '../../converter/issue-draft.converter';
import { RelationDraftConverter } from '../../converter/relation-draft.converter';
import { RelationErrorConverter } from '../../converter/relation-error.converter';
import { RemainingWorkConverter } from '../../converter/remaining-work.converter';
import { IssueCreateRelation, IssueCreateRequest } from '../../entity/issue-create-request.entity';
import { RelationDraft } from '../../entity/relation-draft.entity';
import { RelationMessage } from '../../entity/relation-message.entity';
import { RemainingWorkDto } from '../../model/issue-relation.model';
import { Issue } from '../../model/issue.model';
import { IssueCreateHost, IssueCreateService } from '../../service/issue-create.service';
import { IssueRelationLinkService } from '../../service/issue-relation-link.service';
import { GanttSummaryChoice } from '../issue-gantt/constants/gantt-summary-choice.enum';
import { IssueInfoComponent } from '../issue-detail/components/issue-info/issue-info.component';

interface EstimateQuestion {
    title: string;
    estimated: number;
}

interface FailedLink {
    issue: Issue;
    message: RelationMessage;
}

/** The dialog every new task is written in; a page that shows it answers {@link IssueCreateService}. */
@Component({
    selector: 'app-issue-create-dialog',
    templateUrl: './issue-create-dialog.component.html',
    styleUrls: ['./issue-create-dialog.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class IssueCreateDialogComponent implements IssueCreateHost {
    private readonly router = inject(Router);
    private readonly injector = inject(Injector);
    private readonly aclStore = inject(AclStore);
    private readonly issueCreate = inject(IssueCreateService);
    private readonly notice = inject(NoticeService);
    private readonly link = inject(IssueRelationLinkService);
    private readonly toast = inject(UiToastService);
    private readonly i18n = inject(I18nService);
    private readonly members = toSignal(inject(ProjectMemberStore).users$, { initialValue: [] });

    public readonly project = input.required<Project>();

    protected readonly info = viewChild(IssueInfoComponent);
    private readonly keep = viewChild('keep', { read: ElementRef<HTMLElement> });
    private readonly retry = viewChild('retry', { read: ElementRef<HTMLElement> });

    protected readonly draft = signal<Issue | null>(null);
    protected readonly isDiscardAsked = signal(false);

    /** The open task the new one is linked to. */
    protected readonly relation = signal<IssueCreateRelation | null>(null);
    protected readonly relationDraft = signal<RelationDraft>(
        RelationDraftConverter.toDraft(RelationKind.Child)
    );
    protected readonly isRelationValid = computed(
        () =>
            this.relation() === null ||
            RelationDraftConverter.toOptions(this.relationDraft()) !== null
    );
    protected readonly isLinking = signal(false);
    /** The created task that is not linked yet; the form is gone then. */
    protected readonly failedLink = signal<FailedLink | null>(null);
    protected readonly estimateQuestion = signal<EstimateQuestion | null>(null);
    private remainingWork: RemainingWorkDto | undefined;
    private isSwitching = false;

    protected readonly canClose = (): boolean => {
        const info = this.info();
        if (info?.isCreating() || this.isLinking()) {
            return false;
        }
        if (this.failedLink() || !info?.isDirty()) {
            return true;
        }
        this.askDiscard();
        return false;
    };

    public constructor() {
        this.issueCreate.register(this);
        inject(DestroyRef).onDestroy(() => this.issueCreate.unregister(this));

        // The page being left must not take a request meant for the one that comes.
        effect(() => {
            const idProject = this.idProject();
            if (this.router.currentNavigation() !== null) {
                return;
            }
            untracked(() => {
                const request = this.issueCreate.takeQueued(idProject);
                if (request) {
                    this.open(request);
                }
            });
        });
    }

    public idProject(): number {
        return this.project().idProject;
    }

    public open(request: IssueCreateRequest): void {
        if (this.draft() || !this.aclStore.canCreateIssue()) {
            return;
        }
        const relation = request.relation ?? null;
        this.relation.set(relation);
        if (relation) {
            const isRefused =
                relation.kind === RelationKind.Duplicates ||
                (relation.kind === RelationKind.Parent && relation.hasParent);
            this.relationDraft.set(
                RelationDraftConverter.toDraft(isRefused ? RelationKind.RelatesTo : relation.kind)
            );
        }
        // The ids stay absent on purpose — the form reads their absence as "new task".
        this.draft.set(this.toDraft(request) as Issue);
    }

    protected onCancel(): void {
        this.isSwitching = false;
        if (this.canClose()) {
            this.close();
        }
    }

    protected onKeep(): void {
        this.isSwitching = false;
        this.isDiscardAsked.set(false);
    }

    protected onDiscard(): void {
        if (this.isSwitching) {
            this.switchToExisting();
        } else {
            this.close();
        }
    }

    protected onSwitchToExisting(): void {
        this.isSwitching = true;
        if (this.canClose()) {
            this.switchToExisting();
        }
    }

    protected close(): void {
        this.draft.set(null);
        this.relation.set(null);
        this.failedLink.set(null);
        this.estimateQuestion.set(null);
        this.isDiscardAsked.set(false);
        this.remainingWork = undefined;
        this.isSwitching = false;
    }

    protected onSave(): void {
        this.remainingWork = undefined;
        const question = this.toEstimateQuestion();
        if (question) {
            this.estimateQuestion.set(question);
        } else {
            this.info()?.onSave();
        }
    }

    protected onEstimateChosen(choice: GanttSummaryChoice, question: EstimateQuestion): void {
        this.estimateQuestion.set(null);
        if (choice === GanttSummaryChoice.MoveToSubtask) {
            this.remainingWork = RemainingWorkConverter.toDto(
                question.title,
                this.i18n.instant('ISSUE.GANTT.REMAINING_WORK')
            );
        }
        this.info()?.onSave();
    }

    protected onCreated(issue: Issue): void {
        this.notice.emitIssue(issue, NoticeAction.Create);
        if (this.relation()) {
            this.linkTo(issue);
        } else {
            this.finish(issue);
        }
    }

    protected linkTo(issue: Issue): void {
        const relation = this.relation();
        const options = RelationDraftConverter.toOptions(this.relationDraft());
        if (!relation || !options || this.isLinking()) {
            return;
        }
        this.isLinking.set(true);
        this.link
            .link$({
                ...options,
                idProject: issue.idProject,
                idOpen: relation.issue.idIssuePublic,
                idOther: issue.idIssuePublic,
                remainingWork: this.remainingWork
            })
            .subscribe({
                next: () => {
                    this.isLinking.set(false);
                    this.finish(issue);
                },
                error: error => {
                    this.isLinking.set(false);
                    this.isDiscardAsked.set(false);
                    this.failedLink.set({
                        issue,
                        message: RelationErrorConverter.toMessage(
                            error,
                            options.kind,
                            issue.idIssuePublic
                        )
                    });
                    this.focusOnce(this.retry);
                }
            });
    }

    private finish(issue: Issue): void {
        this.close();
        this.toast.show({
            severity: 'success',
            detail: this.i18n.instant('ISSUE.CREATE.SUCCESS', { id: issue.idIssuePublic }),
            action: {
                label: this.i18n.instant('ISSUE.CREATE.OPEN'),
                run: () =>
                    void this.router.navigate([
                        '/project',
                        issue.idProject,
                        'issue',
                        issue.idIssuePublic
                    ])
            }
        });
    }

    private switchToExisting(): void {
        const chooseExisting = this.relation()?.chooseExisting;
        const { kind } = this.relationDraft();
        this.close();
        chooseExisting?.(kind);
    }

    /** Asked before the task is created, so Cancel leaves nothing behind. */
    private toEstimateQuestion(): EstimateQuestion | null {
        const open = this.relation()?.issue;
        const created = this.info()?.draft();
        const { kind } = this.relationDraft();
        if (!open || !created || (kind !== RelationKind.Child && kind !== RelationKind.Parent)) {
            return null;
        }
        const [parent, child] = kind === RelationKind.Child ? [open, created] : [created, open];
        return RemainingWorkConverter.isAsked(parent, child)
            ? { title: parent.title, estimated: parent.estimated ?? 0 }
            : null;
    }

    private toDraft(request: IssueCreateRequest): ReturnType<typeof IssueDraftConverter.toEmpty> {
        const source = request.cloneSource;
        return source
            ? IssueDraftConverter.toClone(
                  source,
                  this.i18n.instant('ISSUE.COPY_SUFFIX', { title: source.title }),
                  this.members() ?? []
              )
            : IssueDraftConverter.toEmpty(request.idProject);
    }

    private askDiscard(): void {
        this.isDiscardAsked.set(true);
        this.focusOnce(this.keep);
    }

    private focusOnce(button: Signal<ElementRef<HTMLElement> | undefined>): void {
        afterNextRender(() => button()?.nativeElement.querySelector('button')?.focus(), {
            injector: this.injector
        });
    }
}
