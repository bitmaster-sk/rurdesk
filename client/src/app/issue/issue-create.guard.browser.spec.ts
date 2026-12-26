import { Component, NgModule, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router, RouterOutlet, provideRouter, withRouterConfig } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { AclStore } from 'src/app/project/store/acl.store';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { IssueCreateDialogComponent } from './components/issue-create-dialog/issue-create-dialog.component';
import { IssueViewMode } from './constants/issue-view-modes.enum';
import { IssueCreateGuard } from './issue-create.guard';
import { IssueCreateService } from './service/issue-create.service';
import { IssueLastViewStorage } from './util/issue-last-view.storage';

@Component({
    standalone: false,
    template: '<router-outlet /><app-issue-create-dialog [project]="project" />'
})
class ListPageStub {
    protected readonly project = { idProject: 7, name: 'P', color: '' };
}

@Component({ template: '' })
class ViewStub {}

@Component({
    standalone: false,
    template: '<app-issue-create-dialog [project]="project" />'
})
class DetailPageStub {
    protected readonly project = { idProject: 7, name: 'P', color: '' };
}

@Component({ template: '' })
class WikiPageStub {
    private readonly issueCreate = inject(IssueCreateService);

    public ask(): void {
        this.issueCreate.open({ idProject: 7 });
    }
}

@NgModule({
    declarations: [ListPageStub, DetailPageStub, IssueCreateDialogComponent],
    imports: [RouterOutlet]
})
class PagesModule {}

describe('the address of a new task (browser)', () => {
    let harness: RouterTestingHarness;
    let canCreateIssue: ReturnType<typeof signal<boolean>>;

    beforeEach(async () => {
        localStorage.clear();
        canCreateIssue = signal(true);
        TestBed.configureTestingModule({
            imports: [PagesModule, TranslateModule.forRoot()],
            providers: [
                provideNoopAnimations(),
                provideRouter(
                    [
                        {
                            path: 'project/:idProject',
                            children: [
                                { path: 'wiki', component: WikiPageStub },
                                {
                                    path: 'issue/view',
                                    component: ListPageStub,
                                    children: [{ path: '**', component: ViewStub }]
                                },
                                {
                                    path: 'issue/0',
                                    canActivate: [IssueCreateGuard.canActivate],
                                    children: []
                                },
                                { path: 'issue/:idIssuePublic', component: DetailPageStub }
                            ]
                        }
                    ],
                    withRouterConfig({ paramsInheritanceStrategy: 'always' })
                ),
                { provide: AclStore, useValue: { canCreateIssue } },
                { provide: ProjectMemberStore, useValue: { users$: of([]) } },
                { provide: NoticeService, useValue: { emitIssue: vi.fn() } },
                { provide: I18nService, useValue: { instant: (key: string) => key } }
            ]
        }).overrideComponent(IssueCreateDialogComponent, {
            set: { template: '@if (draft()) {<b class="opened"></b>}', styles: [], styleUrls: [] }
        });
        harness = await RouterTestingHarness.create();
    });

    afterEach(() => localStorage.clear());

    const url = (): string => TestBed.inject(Router).url;
    async function dialogs(): Promise<number> {
        await harness.fixture.whenStable();
        harness.detectChanges();
        return document.querySelectorAll('.opened').length;
    }

    it('opens the dialog over the table when no view was visited', async () => {
        await harness.navigateByUrl('/project/7/issue/0');

        expect(url()).toBe('/project/7/issue/view/table');
        expect(await dialogs()).toBe(1);
    });

    it('opens the dialog over the last view', async () => {
        IssueLastViewStorage.save(7, IssueViewMode.KANBAN);

        await harness.navigateByUrl('/project/7/issue/0');

        expect(url()).toBe('/project/7/issue/view/kanban');
        expect(await dialogs()).toBe(1);
    });

    it.each(['/project/7/issue/view/table', '/project/7/issue/5'])(
        'opens the dialog coming from %s',
        async from => {
            await harness.navigateByUrl(from);
            expect(await dialogs()).toBe(0);

            await TestBed.inject(Router).navigateByUrl('/project/7/issue/0');

            expect(await dialogs()).toBe(1);
            expect(url()).toBe('/project/7/issue/view/table');
        }
    );

    it('opens the dialog for a page that has none', async () => {
        const wiki = await harness.navigateByUrl('/project/7/wiki', WikiPageStub);

        wiki.ask();

        await vi.waitFor(() => expect(url()).toBe('/project/7/issue/view/table'));
        expect(await dialogs()).toBe(1);
    });

    it('shows a reader the tasks without the dialog, also after the right comes', async () => {
        canCreateIssue.set(false);
        await harness.navigateByUrl('/project/7/issue/0');

        expect(url()).toBe('/project/7/issue/view/table');
        expect(await dialogs()).toBe(0);

        canCreateIssue.set(true);
        expect(await dialogs()).toBe(0);
    });
});
