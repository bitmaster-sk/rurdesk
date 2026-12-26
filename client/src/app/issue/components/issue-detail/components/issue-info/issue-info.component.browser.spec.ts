import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Router } from '@angular/router';
import { NEVER, Subject, of } from 'rxjs';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { IssueTypeStore } from 'src/app/issue-type/store/issue-type.store';
import { TagStore } from 'src/app/tag/store/tag.store';
import { GitIntegrationApi } from 'src/app/project/api/git-integration.api.service';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { AclStore } from 'src/app/project/store/acl.store';
import { ProjectStore } from 'src/app/project/project.store';
import { SeverityStore } from 'src/app/severity/store/severity.store';
import { StateStore } from 'src/app/state/store/state.store';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { PinApi } from 'src/app/pin/api/pin.api.service';
import { MrDiffApi } from 'src/app/issue/api/mr-diff.api.service';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IssueApi } from '../../../../api/issue.api.service';
import { Issue } from '../../../../model/issue.model';
import { IssueCreateService } from '../../../../service/issue-create.service';
import { IssueInfoComponent } from './issue-info.component';
import { CiStatus, MrState, MrStatus } from 'src/app/project/model/git-integration.model';
import { MrStatusNotice } from 'src/app/shared/notice/model/mr-status-notice.model';
import { TrackerService } from 'src/app/shared/tracker/tracker.service';
import { Track } from 'src/app/shared/tracker/model/track.model';

const ISSUE: Issue = {
    idIssue: 10,
    idIssuePublic: 42,
    idProject: 7,
    title: 'Some issue',
    description: 'body',
    assignedTo: null,
    estimated: 0,
    idGitIntegration: 3,
    mrId: 'mr-123'
} as unknown as Issue;

describe('IssueInfoComponent — live MR status notice (browser)', () => {
    let mrStatus$: Subject<unknown>;
    let tracksChanged$: Subject<boolean>;
    let tracksForIssue: Track[];
    let loadStatus$: ReturnType<typeof vi.fn>;
    let getIntegration$: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        mrStatus$ = new Subject<unknown>();
        tracksChanged$ = new Subject<boolean>();
        tracksForIssue = [];
        loadStatus$ = vi.fn(() => NEVER);
        getIntegration$ = vi.fn(() => NEVER);
        await TestBed.configureTestingModule({
            declarations: [IssueInfoComponent],
            providers: [
                {
                    provide: IssueApi,
                    useValue: { update$: vi.fn().mockReturnValue(of(ISSUE)) }
                },
                { provide: StateStore, useValue: { statesByProject$: () => of([]) } },
                { provide: SeverityStore, useValue: { severitiesByProject$: () => of([]) } },
                { provide: IssueTypeStore, useValue: { issueTypesByProject$: () => of([]) } },
                {
                    provide: TagStore,
                    useValue: { tagsByProject$: () => of([]), isDeleted: () => false }
                },
                {
                    provide: ProjectMemberStore,
                    useValue: { users$: of([]), usersMap$: of(new Map()) }
                },
                { provide: ProjectStore, useValue: { project$: of({ idProject: 7, name: 'p' }) } },
                { provide: AuthStore, useValue: { getUser: () => ({ idUser: 1 }) } },
                { provide: PinApi, useValue: { insert$: () => NEVER } },
                {
                    provide: AclStore,
                    useValue: { canCreateIssue: () => true }
                },
                {
                    provide: MrDiffApi,
                    useValue: { loadStatus$, load$: () => NEVER }
                },
                { provide: GitIntegrationApi, useValue: { loadOne$: getIntegration$ } },
                { provide: Router, useValue: { navigate: vi.fn() } },
                { provide: NoticeService, useValue: { mrStatus$: mrStatus$.asObservable() } },
                {
                    provide: TrackerService,
                    useValue: {
                        tracksChanged$: tracksChanged$.asObservable(),
                        loadTracks$: () => of(tracksForIssue)
                    }
                }
            ]
        })
            .overrideComponent(IssueInfoComponent, { set: { template: '' } })
            .compileComponents();
    });

    it('patches the linked MR badge from a matching mr_status notice', () => {
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', ISSUE);
        fixture.detectChanges();

        const notice: MrStatusNotice = {
            idIssue: 10,
            idGitIntegration: 3,
            idMr: 'mr-123',
            state: 'open',
            approved: true,
            ciStatus: 'success',
            webUrl: 'https://host/mr/123',
            headSha: 'def456'
        };
        mrStatus$.next({
            subject: 'mr_status',
            action: 'u',
            payload: notice
        });
        fixture.detectChanges();

        const expectedStatus: MrStatus = {
            state: MrState.Open,
            approved: true,
            ciStatus: CiStatus.Success,
            webUrl: 'https://host/mr/123',
            headSha: 'def456'
        };
        expect(
            (fixture.componentInstance as unknown as { mrStatus: () => MrStatus | null }).mrStatus()
        ).toEqual(expectedStatus);
    });

    it('patches the badge to merged from a terminal mr_status notice', () => {
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', ISSUE);
        fixture.detectChanges();

        mrStatus$.next({
            subject: 'mr_status',
            action: 'u',
            payload: {
                idIssue: 10,
                idGitIntegration: 3,
                idMr: 'mr-123',
                state: 'merged',
                approved: true,
                ciStatus: 'success',
                webUrl: 'https://host/mr/123',
                headSha: 'def456'
            } satisfies MrStatusNotice
        });
        fixture.detectChanges();

        expect(
            (fixture.componentInstance as unknown as { mrStatus: () => MrStatus | null }).mrStatus()
                ?.state
        ).toBe(MrState.Merged);
    });

    it('keeps badge, panel and requests untouched when an issue notice swaps the object', () => {
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', ISSUE);
        fixture.detectChanges();

        mrStatus$.next({
            subject: 'mr_status',
            action: 'u',
            payload: {
                idIssue: 10,
                idGitIntegration: 3,
                idMr: 'mr-123',
                state: 'merged',
                approved: true,
                ciStatus: 'success',
                webUrl: 'https://host/mr/123',
                headSha: 'def456'
            } satisfies MrStatusNotice
        });
        fixture.detectChanges();

        const component = fixture.componentInstance as unknown as {
            mrStatus: () => MrStatus | null;
            isPrPanelCollapsed: { (): boolean; set: (value: boolean) => void };
        };
        component.isPrPanelCollapsed.set(false);
        const patched = component.mrStatus();

        fixture.componentRef.setInput('issue', { ...ISSUE, idState: 3, title: 'renamed' });
        fixture.detectChanges();

        expect(component.mrStatus()).toBe(patched);
        expect(component.isPrPanelCollapsed()).toBe(false);
        expect(loadStatus$).toHaveBeenCalledTimes(1);
        expect(getIntegration$).toHaveBeenCalledTimes(1);
    });

    it('resets and reloads when the issue points at a different MR', () => {
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', ISSUE);
        fixture.detectChanges();

        mrStatus$.next({
            subject: 'mr_status',
            action: 'u',
            payload: {
                idIssue: 10,
                idGitIntegration: 3,
                idMr: 'mr-123',
                state: 'open',
                approved: false,
                ciStatus: 'pending',
                webUrl: 'https://host/mr/123',
                headSha: 'def456'
            } satisfies MrStatusNotice
        });
        fixture.detectChanges();

        fixture.componentRef.setInput('issue', { ...ISSUE, mrId: 'mr-999' });
        fixture.detectChanges();

        const component = fixture.componentInstance as unknown as {
            mrStatus: () => MrStatus | null;
        };
        expect(component.mrStatus()).toBeNull();
        expect(loadStatus$).toHaveBeenCalledTimes(2);
        expect(getIntegration$).toHaveBeenCalledTimes(1);
    });
    it('re-sums the tracked total when a timer is submitted elsewhere', () => {
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', ISSUE);
        fixture.detectChanges();

        const half: Partial<Track> = { tracked: 1800 };
        const hour: Partial<Track> = { tracked: 3600 };
        tracksForIssue = [half, hour] as Track[];
        tracksChanged$.next(true);

        expect(fixture.componentInstance.currentIssue()?.tracked).toBe(5400);
    });
});

describe('IssueInfoComponent — summary task', () => {
    let mrStatus$: Subject<unknown>;
    let tracksChanged$: Subject<boolean>;
    let tracksForIssue: Track[];
    let loadStatus$: ReturnType<typeof vi.fn>;
    let getIntegration$: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        mrStatus$ = new Subject<unknown>();
        tracksChanged$ = new Subject<boolean>();
        tracksForIssue = [];
        loadStatus$ = vi.fn(() => NEVER);
        getIntegration$ = vi.fn(() => NEVER);
        await TestBed.configureTestingModule({
            declarations: [IssueInfoComponent],
            providers: [
                {
                    provide: IssueApi,
                    useValue: { update$: vi.fn().mockReturnValue(of(ISSUE)) }
                },
                { provide: StateStore, useValue: { statesByProject$: () => of([]) } },
                { provide: SeverityStore, useValue: { severitiesByProject$: () => of([]) } },
                { provide: IssueTypeStore, useValue: { issueTypesByProject$: () => of([]) } },
                {
                    provide: TagStore,
                    useValue: { tagsByProject$: () => of([]), isDeleted: () => false }
                },
                {
                    provide: ProjectMemberStore,
                    useValue: { users$: of([]), usersMap$: of(new Map()) }
                },
                { provide: ProjectStore, useValue: { project$: of({ idProject: 7, name: 'p' }) } },
                { provide: AuthStore, useValue: { getUser: () => ({ idUser: 1 }) } },
                { provide: PinApi, useValue: { insert$: () => NEVER } },
                {
                    provide: AclStore,
                    useValue: { canCreateIssue: () => true }
                },
                {
                    provide: MrDiffApi,
                    useValue: { loadStatus$, load$: () => NEVER }
                },
                { provide: GitIntegrationApi, useValue: { loadOne$: getIntegration$ } },
                { provide: Router, useValue: { navigate: vi.fn() } },
                { provide: NoticeService, useValue: { mrStatus$: mrStatus$.asObservable() } },
                {
                    provide: TrackerService,
                    useValue: {
                        tracksChanged$: tracksChanged$.asObservable(),
                        loadTracks$: () => of(tracksForIssue)
                    }
                }
            ]
        })
            .overrideComponent(IssueInfoComponent, { set: { template: '' } })
            .compileComponents();
    });

    it('locks the computed dates and leaves them out of a save', () => {
        const summary: Issue = {
            ...ISSUE,
            isSummary: true,
            estimated: 7200,
            scheduledAt: new Date()
        };
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', summary);
        fixture.detectChanges();
        const cmp = fixture.componentInstance;
        expect(cmp.form.controls.scheduledAt.disabled).toBe(true);
        expect(cmp.form.controls.estimated.disabled).toBe(true);

        cmp.onSave();

        const update$ = TestBed.inject(IssueApi).update$ as ReturnType<typeof vi.fn>;
        const changes = update$.mock.calls.at(-1)![2];
        expect(changes).not.toHaveProperty('scheduledAt');
        expect(changes).not.toHaveProperty('estimated');
    });

    it('shows 0h as the tracked total only for a summary task with no time', () => {
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', { ...ISSUE, tracked: 0, isSummary: true });
        fixture.detectChanges();
        expect(fixture.componentInstance.trackedTotal()).toBe('0h');

        fixture.componentRef.setInput('issue', { ...ISSUE, tracked: 0, isSummary: false });
        fixture.detectChanges();
        expect(fixture.componentInstance.trackedTotal()).toBe('');

        fixture.componentRef.setInput('issue', { ...ISSUE, tracked: 2700, isSummary: false });
        fixture.detectChanges();
        expect(fixture.componentInstance.trackedTotal()).toBe('45m');
    });
});

describe('IssueInfoComponent — "New task" menu action', () => {
    let openCreate: ReturnType<typeof vi.fn>;
    let canCreateIssue: ReturnType<typeof signal<boolean>>;
    let canDeleteIssue: ReturnType<typeof signal<boolean>>;

    beforeEach(async () => {
        openCreate = vi.fn();
        canCreateIssue = signal(true);
        canDeleteIssue = signal(true);
        await TestBed.configureTestingModule({
            declarations: [IssueInfoComponent],
            providers: [
                {
                    provide: IssueApi,
                    useValue: { update$: vi.fn().mockReturnValue(of(ISSUE)) }
                },
                { provide: StateStore, useValue: { statesByProject$: () => of([]) } },
                { provide: SeverityStore, useValue: { severitiesByProject$: () => of([]) } },
                { provide: IssueTypeStore, useValue: { issueTypesByProject$: () => of([]) } },
                {
                    provide: TagStore,
                    useValue: { tagsByProject$: () => of([]), isDeleted: () => false }
                },
                {
                    provide: ProjectMemberStore,
                    useValue: { users$: of([]), usersMap$: of(new Map()) }
                },
                { provide: ProjectStore, useValue: { project$: of({ idProject: 7 }) } },
                { provide: AuthStore, useValue: { getUser: () => ({ idUser: 1 }) } },
                { provide: PinApi, useValue: { insert$: () => NEVER } },
                {
                    provide: AclStore,
                    useValue: { canCreateIssue, canDeleteIssue }
                },
                {
                    provide: MrDiffApi,
                    useValue: { loadStatus$: vi.fn(() => NEVER), load$: () => NEVER }
                },
                { provide: GitIntegrationApi, useValue: { loadOne$: vi.fn(() => NEVER) } },
                { provide: IssueCreateService, useValue: { open: openCreate } },
                { provide: NoticeService, useValue: { mrStatus$: NEVER } },
                {
                    provide: TrackerService,
                    useValue: { tracksChanged$: NEVER, loadTracks$: () => of([]) }
                }
            ]
        })
            .overrideComponent(IssueInfoComponent, { set: { template: '' } })
            .compileComponents();
    });

    it('includes a "New task" item that opens the new-task dialog', () => {
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', ISSUE);
        fixture.detectChanges();

        const actions = fixture.componentInstance.actions();
        const newTask = actions.find(a => a.labelKey === 'COMMAND.ACTION.CREATE_ISSUE');
        expect(newTask).toBeDefined();
        newTask!.command!();
        expect(openCreate).toHaveBeenCalledWith({ idProject: 7 });
    });

    it('includes a "Clone task" item that opens the new-task dialog with the source', () => {
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', ISSUE);
        fixture.detectChanges();

        const actions = fixture.componentInstance.actions();
        const clone = actions.find(a => a.labelKey === 'ISSUE.MENU.CLONE');
        expect(clone).toBeDefined();
        expect(clone!.icon).toBe('copy');
        clone!.command!();
        expect(openCreate).toHaveBeenCalledWith({ idProject: 7, cloneSource: ISSUE });
    });

    it('omits the "Clone task" item when canCreateIssue() is false', () => {
        canCreateIssue.set(false);
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', ISSUE);
        fixture.detectChanges();

        const actions = fixture.componentInstance.actions();
        expect(actions.find(a => a.labelKey === 'ISSUE.MENU.CLONE')).toBeUndefined();
    });

    it('adds scissors icon to Split sub-item', () => {
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', ISSUE);
        fixture.detectChanges();

        const actions = fixture.componentInstance.actions();
        const aiGroup = actions.find(a => a.labelKey === 'AI.SINGULAR');
        const split = aiGroup!.items!.find(i => i.labelKey === 'SPLIT.SINGULAR');
        expect(split!.icon).toBe('scissors');
    });

    it('adds pin icon to both Pin sub-items', () => {
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', ISSUE);
        fixture.detectChanges();

        const actions = fixture.componentInstance.actions();
        const pinGroup = actions.find(a => a.labelKey === 'ISSUE.PIN.SINGULAR');
        const toProject = pinGroup!.items!.find(i => i.labelKey === 'ISSUE.PIN.TO.PROJECT.PAGE');
        const toMyPage = pinGroup!.items!.find(i => i.labelKey === 'ISSUE.PIN.TO.MY.PAGE');
        expect(toProject!.icon).toBe('pin');
        expect(toMyPage!.icon).toBe('pin');
    });

    it('omits the "New task" item when canCreateIssue() is false', () => {
        canCreateIssue.set(false);
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', ISSUE);
        fixture.detectChanges();

        const actions = fixture.componentInstance.actions();
        expect(actions.find(a => a.labelKey === 'COMMAND.ACTION.CREATE_ISSUE')).toBeUndefined();
    });
});

describe('IssueInfoComponent — "Delete task" menu action', () => {
    let canDeleteIssue: ReturnType<typeof signal<boolean>>;
    let navigate: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        navigate = vi.fn();
        canDeleteIssue = signal(true);
        await TestBed.configureTestingModule({
            declarations: [IssueInfoComponent],
            providers: [
                {
                    provide: IssueApi,
                    useValue: { update$: vi.fn().mockReturnValue(of(ISSUE)) }
                },
                { provide: StateStore, useValue: { statesByProject$: () => of([]) } },
                { provide: SeverityStore, useValue: { severitiesByProject$: () => of([]) } },
                { provide: IssueTypeStore, useValue: { issueTypesByProject$: () => of([]) } },
                {
                    provide: TagStore,
                    useValue: { tagsByProject$: () => of([]), isDeleted: () => false }
                },
                {
                    provide: ProjectMemberStore,
                    useValue: { users$: of([]), usersMap$: of(new Map()) }
                },
                { provide: ProjectStore, useValue: { project$: of({ idProject: 7 }) } },
                { provide: AuthStore, useValue: { getUser: () => ({ idUser: 1 }) } },
                { provide: PinApi, useValue: { insert$: () => NEVER } },
                {
                    provide: AclStore,
                    useValue: { canCreateIssue: () => true, canDeleteIssue }
                },
                {
                    provide: MrDiffApi,
                    useValue: { loadStatus$: vi.fn(() => NEVER), load$: () => NEVER }
                },
                { provide: GitIntegrationApi, useValue: { loadOne$: vi.fn(() => NEVER) } },
                { provide: Router, useValue: { navigate } },
                { provide: NoticeService, useValue: { mrStatus$: NEVER } },
                {
                    provide: TrackerService,
                    useValue: { tracksChanged$: NEVER, loadTracks$: () => of([]) }
                }
            ]
        })
            .overrideComponent(IssueInfoComponent, { set: { template: '' } })
            .compileComponents();
    });

    it('emits deleteRequested when the delete action is invoked', () => {
        const fixture = TestBed.createComponent(IssueInfoComponent);
        const emitted: Issue[] = [];
        fixture.componentInstance.deleteRequested.subscribe(i => emitted.push(i));
        fixture.componentRef.setInput('issue', ISSUE);
        fixture.detectChanges();

        const deleteAction = fixture.componentInstance
            .actions()
            .find(a => a.labelKey === 'ISSUE.MENU.DELETE');
        expect(deleteAction).toBeDefined();
        deleteAction!.command!();
        expect(emitted).toEqual([ISSUE]);
    });

    it('omits the delete action when canDeleteIssue() is false', () => {
        canDeleteIssue.set(false);
        const fixture = TestBed.createComponent(IssueInfoComponent);
        fixture.componentRef.setInput('issue', ISSUE);
        fixture.detectChanges();
        expect(
            fixture.componentInstance.actions().find(a => a.labelKey === 'ISSUE.MENU.DELETE')
        ).toBeUndefined();
    });
});
