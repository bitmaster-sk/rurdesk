import { Component, forwardRef, input, output, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router, provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { page } from 'vitest/browser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { User } from 'src/app/auth/model/user.model';
import { Project } from 'src/app/project/model/project.model';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { AclStore } from 'src/app/project/store/acl.store';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { SecDurationPipe } from 'src/app/shared/duration/sec-duration.pipe';
import { UiToastService } from 'src/app/ui/service/ui-toast.service';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { Fixtures } from 'src/testing/fixtures';
import { TablerIconStub } from 'src/testing/stubs';
import { RelationKind } from '../../constants/relation-kind.enum';
import { IssueCreateRelation } from '../../entity/issue-create-request.entity';
import { Issue } from '../../model/issue.model';
import { IssueCreateService } from '../../service/issue-create.service';
import { IssueRelationLinkService } from '../../service/issue-relation-link.service';
import { IssueInfoComponent } from '../issue-detail/components/issue-info/issue-info.component';
import { GanttSummaryDialogComponent } from '../issue-gantt/components/gantt-summary-dialog/gantt-summary-dialog';
import { RelationFieldsComponent } from '../relation-fields/relation-fields.component';
import { IssueCreateDialogComponent } from './issue-create-dialog.component';
import 'src/tailwind.css';
import 'src/styles.scss';

@Component({
    selector: 'app-issue-info',
    template: '<input class="info-field" [id]="idPrefix() + \'issue-title\'" />',
    providers: [{ provide: IssueInfoComponent, useExisting: forwardRef(() => IssueInfoStub) }]
})
class IssueInfoStub {
    public readonly issue = input<Issue | null>(null);
    public readonly project = input<unknown>(null);
    public readonly idPrefix = input('');
    public readonly created = output<Issue>();

    public readonly canCreate = signal(true);
    public readonly isCreating = signal(false);
    public isTouched = false;
    public readonly onSave = vi.fn();

    public readonly draft = vi.fn(() => ({ title: 'New one', estimated: 0, scheduledAt: null }));

    public isDirty(): boolean {
        return this.isTouched;
    }
}

const PROJECT: Project = { idProject: 7, name: 'P', color: '#fff' };
const CREATED = Fixtures.issue({ idIssue: 10, idIssuePublic: 42, idProject: 7 });

describe('IssueCreateDialogComponent (browser)', () => {
    let fixture: ComponentFixture<IssueCreateDialogComponent>;
    let canCreateIssue: ReturnType<typeof signal<boolean>>;
    let emitIssue: ReturnType<typeof vi.fn>;
    let users$: BehaviorSubject<User[]>;
    const link$ = vi.fn();

    beforeEach(async () => {
        canCreateIssue = signal(true);
        emitIssue = vi.fn();
        link$.mockReset().mockReturnValue(of(undefined));
        users$ = new BehaviorSubject<User[]>([]);
        await TestBed.configureTestingModule({
            declarations: [
                IssueCreateDialogComponent,
                RelationFieldsComponent,
                GanttSummaryDialogComponent,
                SecDurationPipe
            ],
            imports: [
                TranslateModule.forRoot(),
                UiModule,
                FormsModule,
                IssueInfoStub,
                TablerIconStub
            ],
            providers: [
                provideNoopAnimations(),
                provideRouter([]),
                { provide: AclStore, useValue: { canCreateIssue } },
                { provide: ProjectMemberStore, useValue: { users$ } },
                { provide: NoticeService, useValue: { emitIssue } },
                { provide: IssueRelationLinkService, useValue: { link$ } },
                {
                    provide: I18nService,
                    useValue: {
                        instant: (key: string, params?: object) =>
                            params ? `${key} ${JSON.stringify(params)}` : key
                    }
                }
            ]
        }).compileComponents();
        fixture = TestBed.createComponent(IssueCreateDialogComponent);
        fixture.componentRef.setInput('project', PROJECT);
        fixture.detectChanges();
    });

    afterEach(async () => {
        fixture.destroy();
        await page.viewport(1280, 800);
    });

    function open(cloneSource?: Issue): void {
        TestBed.inject(IssueCreateService).open({ idProject: 7, cloneSource });
        fixture.detectChanges();
    }

    const panel = (): HTMLElement | null => document.querySelector('.ui-dialog');
    const button = (id: string): HTMLButtonElement =>
        document.querySelector(`[data-testid="${id}"] button`) as HTMLButtonElement;
    const info = (): IssueInfoStub =>
        fixture.debugElement.query(By.directive(IssueInfoStub)).componentInstance as IssueInfoStub;

    function pressEscape(): void {
        document.body.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        );
        fixture.detectChanges();
    }

    it('opens an empty form in the project', () => {
        expect(panel()).toBeNull();

        open();

        expect(panel()).not.toBeNull();
        expect(info().issue()).toEqual(expect.objectContaining({ idProject: 7, title: '' }));
        expect(info().issue()?.idIssue).toBeUndefined();
        expect(info().project()).toBe(PROJECT);
    });

    it('opens a clone with the marked title and without a disabled assignee', () => {
        users$.next([Fixtures.user({ idUser: 4, isActive: false })]);

        open(Fixtures.issue({ idProject: 7, title: 'Invoice', assignedTo: 4 }));

        expect(info().issue()).toEqual(
            expect.objectContaining({
                title: 'ISSUE.COPY_SUFFIX {"title":"Invoice"}',
                assignedTo: null
            })
        );
    });

    it('does not open for a reader', () => {
        canCreateIssue.set(false);
        open();
        expect(panel()).toBeNull();
    });

    it('opens what was asked for before the page was there, once', () => {
        fixture.destroy();
        TestBed.inject(IssueCreateService).queue(7);

        fixture = TestBed.createComponent(IssueCreateDialogComponent);
        fixture.componentRef.setInput('project', PROJECT);
        fixture.detectChanges();
        expect(panel()).not.toBeNull();

        fixture.destroy();
        fixture = TestBed.createComponent(IssueCreateDialogComponent);
        fixture.componentRef.setInput('project', PROJECT);
        fixture.detectChanges();
        expect(panel()).toBeNull();
    });

    it('creates only when the form allows it', () => {
        open();
        info().canCreate.set(false);
        fixture.detectChanges();
        expect(button('issue-create-save').disabled).toBe(true);

        info().canCreate.set(true);
        fixture.detectChanges();
        button('issue-create-save').click();
        expect(info().onSave).toHaveBeenCalledTimes(1);
    });

    it('closes after the task was created and offers to open it', () => {
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        open();
        info().isTouched = true;

        info().created.emit(CREATED);
        fixture.detectChanges();

        expect(panel()).toBeNull();
        expect(emitIssue).toHaveBeenCalledWith(CREATED, NoticeAction.Create);
        const [toast] = TestBed.inject(UiToastService).toasts();
        expect(toast.detail).toBe('ISSUE.CREATE.SUCCESS {"id":42}');
        expect(navigate).not.toHaveBeenCalled();

        toast.action!.run();
        expect(navigate).toHaveBeenCalledWith(['/project', 7, 'issue', 42]);
    });

    it('closes an untouched form at once', () => {
        open();
        pressEscape();
        expect(panel()).toBeNull();
    });

    it('asks before it throws away a written task', async () => {
        open();
        info().isTouched = true;

        pressEscape();
        await fixture.whenStable();
        expect(panel()).not.toBeNull();
        expect(document.activeElement).toBe(button('issue-create-keep'));

        button('issue-create-keep').click();
        fixture.detectChanges();
        expect(button('issue-create-keep')).toBeNull();
        expect(panel()).not.toBeNull();

        button('issue-create-cancel').click();
        fixture.detectChanges();
        expect(panel()).not.toBeNull();
        button('issue-create-discard').click();
        fixture.detectChanges();
        expect(panel()).toBeNull();
    });

    it('starts the next task empty after one was thrown away', () => {
        open();
        const first = info();
        first.isTouched = true;
        pressEscape();
        button('issue-create-discard').click();
        fixture.detectChanges();

        open();

        expect(info()).not.toBe(first);
        expect(button('issue-create-keep')).toBeNull();
    });

    it('stays open while the task is being created', () => {
        open();
        info().isCreating.set(true);
        fixture.detectChanges();

        pressEscape();

        expect(panel()).not.toBeNull();
        expect(button('issue-create-keep')).toBeNull();
    });

    it('gives its fields ids of their own, so labels hold over an open task', () => {
        open();
        expect(info().idPrefix()).not.toBe('');
    });

    describe('for a task linked to the open one', () => {
        const parent = Fixtures.issue({ idIssuePublic: 5, idProject: 7, title: 'Release' });
        const text = () => panel()?.textContent ?? '';

        const openLinked = (relation: Partial<IssueCreateRelation> = {}): void => {
            TestBed.inject(IssueCreateService).open({
                idProject: 7,
                relation: {
                    issue: parent,
                    kind: RelationKind.Child,
                    hasParent: false,
                    chooseExisting: vi.fn(),
                    ...relation
                }
            });
            fixture.detectChanges();
        };
        const emitCreated = (): void => {
            info().created.emit(CREATED);
            fixture.detectChanges();
        };

        it('links the subtask after it was created and closes', () => {
            openLinked();
            expect(text()).toContain('ISSUE.RELATIONS.DIALOG.TITLE');
            button('issue-create-save').click();
            expect(link$).not.toHaveBeenCalled();

            emitCreated();
            expect(link$.mock.calls).toEqual([
                [
                    expect.objectContaining({
                        idProject: 7,
                        idOpen: 5,
                        idOther: 42,
                        kind: RelationKind.Child
                    })
                ]
            ]);
            expect(emitIssue).toHaveBeenCalledWith(CREATED, NoticeAction.Create);
            expect(panel()).toBeNull();
        });

        it('offers every relation but a duplicate', () => {
            openLinked({ kind: RelationKind.Schedules });
            document.querySelector<HTMLElement>('#new-relation-kind')!.click();
            fixture.detectChanges();
            expect(
                [...document.querySelectorAll('[role="option"]')].map(o => o.textContent?.trim())
            ).toEqual([
                'ISSUE.RELATIONS.KIND.CHILD',
                'ISSUE.RELATIONS.KIND.PARENT',
                'ISSUE.RELATIONS.KIND.SCHEDULED_BY',
                'ISSUE.RELATIONS.KIND.SCHEDULES',
                'ISSUE.RELATIONS.KIND.RELATES_TO'
            ]);
        });

        it('goes back to an existing task with the same relation', () => {
            const chooseExisting = vi.fn();
            openLinked({ kind: RelationKind.Schedules, chooseExisting });
            document.querySelector<HTMLButtonElement>('ui-choice button')!.click();
            fixture.detectChanges();
            expect(chooseExisting).toHaveBeenCalledExactlyOnceWith(RelationKind.Schedules);
            expect(panel()).toBeNull();
        });

        it('does not throw a written task away when going back', () => {
            const chooseExisting = vi.fn();
            openLinked({ kind: RelationKind.Schedules, chooseExisting });
            info().isTouched = true;
            document.querySelector<HTMLButtonElement>('ui-choice button')!.click();
            fixture.detectChanges();
            expect(chooseExisting).not.toHaveBeenCalled();
            const [existing, created] = document.querySelectorAll('ui-choice button');
            expect(existing.getAttribute('aria-pressed')).toBe('false');
            expect(created.getAttribute('aria-pressed')).toBe('true');

            button('issue-create-discard').click();
            fixture.detectChanges();
            expect(chooseExisting).toHaveBeenCalledOnce();
        });

        it('keeps the number of the task and repeats only the link when linking fails', () => {
            link$.mockReturnValueOnce(throwError(() => new Error('offline')));
            TestBed.inject(TranslateService).setTranslation('en', en);
            TestBed.inject(TranslateService).use('en');
            openLinked();
            info().isTouched = true;
            emitCreated();
            TestBed.tick();

            expect(text()).toContain('Task #42 was created, but it was not linked');
            expect(button('issue-create-save')).toBeNull();
            expect(document.activeElement).toBe(button('issue-create-retry'));

            button('issue-create-retry').click();
            fixture.detectChanges();
            expect(link$).toHaveBeenCalledTimes(2);
            expect(info).toThrow();
            expect(emitIssue).toHaveBeenCalledOnce();
            expect(panel()).toBeNull();
        });

        it('closes without a question when the task exists but is not linked', () => {
            link$.mockReturnValueOnce(throwError(() => new Error('offline')));
            openLinked();
            info().isTouched = true;
            emitCreated();
            pressEscape();
            expect(panel()).toBeNull();
        });

        it('stays open while it links', () => {
            const linking = new Subject<void>();
            link$.mockReturnValue(linking);
            openLinked();
            emitCreated();
            pressEscape();
            expect(panel()).not.toBeNull();

            linking.next();
            fixture.detectChanges();
            expect(panel()).toBeNull();
        });

        it('asks about the estimate of the parent before the task is created', () => {
            openLinked({ issue: { ...parent, estimated: 3600 } });
            info().draft.mockReturnValue({
                title: 'New one',
                estimated: 0,
                scheduledAt: new Date() as never
            });
            button('issue-create-save').click();
            fixture.detectChanges();
            expect(info().onSave).not.toHaveBeenCalled();

            button('gantt-summary-dialog-move').click();
            fixture.detectChanges();
            expect(info().onSave).toHaveBeenCalledOnce();
            emitCreated();
            expect(link$.mock.calls[0][0].remainingWork.title).toContain('Release');
        });

        it('creates nothing after Cancel of that question', () => {
            openLinked({ issue: { ...parent, estimated: 3600 } });
            info().draft.mockReturnValue({
                title: 'New one',
                estimated: 0,
                scheduledAt: new Date() as never
            });
            button('issue-create-save').click();
            fixture.detectChanges();
            button('gantt-summary-dialog-cancel').click();
            fixture.detectChanges();
            expect(info().onSave).not.toHaveBeenCalled();
            expect(document.querySelector('[data-testid="issue-create-save"]')).not.toBeNull();
        });
    });

    it('fills the screen of a phone', async () => {
        await page.viewport(390, 844);
        open();

        const box = panel()!.getBoundingClientRect();
        expect([box.left, box.top, box.width, box.height]).toEqual([0, 0, 390, 844]);
        expect(button('issue-create-save').getBoundingClientRect().height).toBeGreaterThanOrEqual(
            44
        );
    });
});
