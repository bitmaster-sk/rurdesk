import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { MarkdownModule } from 'ngx-markdown';
import { EMPTY, Observable, Subject, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { IssueLinkApi } from 'src/app/link/api/issue-link.api.service';
import { IssueLinkPickerComponent } from 'src/app/link/components/issue-link-picker/issue-link-picker.component';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { AttachmentApi } from 'src/app/shared/attachment/api/attachment.api.service';
import { AttachmentRenderDirective } from 'src/app/shared/attachment/directives/attachment-render.directive';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { TablerIconStub, AttachmentLightboxStub } from 'src/testing/stubs';
import { UiModule } from 'src/app/ui/ui.module';
import { WikiApi } from '../../api/wiki.api.service';
import { WikiConflictComponent } from '../../components/wiki-conflict/wiki-conflict.component';
import { WikiEditorComponent } from '../../components/wiki-editor/wiki-editor.component';
import { WikiTablePickerComponent } from '../../components/wiki-table-picker/wiki-table-picker.component';
import { WikiAgentAccess } from '../../constants/wiki-agent-access.enum';
import { WikiMergeChunkKind } from '../../constants/wiki-merge-chunk-kind.enum';
import { WikiSpaceKind } from '../../constants/wiki-space-kind.enum';
import { WikiMermaidDirective } from '../../directives/wiki-mermaid.directive';
import { WikiPlantUmlDirective } from '../../directives/wiki-plantuml.directive';
import { WikiPage, WikiPageView } from '../../model/wiki-page.model';
import { WikiTree, WikiTreeNode } from '../../model/wiki-tree.model';
import { WikiTreeStore } from '../../store/wiki-tree.store';
import { WikiEditPage } from './wiki-edit.page';

const projectSpace = { idSpace: 2, canEdit: true, canManage: true };
const sharedSpace = { idSpace: 1, canEdit: true, canManage: false };

function node(idPage: number, title: string, idParent: number | null, rank: string): WikiTreeNode {
    return {
        idPage,
        idSpace: 2,
        idParent,
        slug: title.toLowerCase(),
        title,
        agentAccess: WikiAgentAccess.OnDemand,
        rank
    };
}

// Setup (edited) > Child > Grandchild; Other > Deep
const tree: WikiTree = {
    spaces: [
        { ...projectSpace, kind: WikiSpaceKind.Project, idHomePage: null },
        { ...sharedSpace, kind: WikiSpaceKind.Instance, idHomePage: null }
    ],
    nodes: [
        node(40, 'Setup', 50, 'a'),
        node(41, 'Child', 40, 'a'),
        node(42, 'Grandchild', 41, 'a'),
        node(50, 'Other', null, 'b'),
        node(51, 'Deep', 50, 'b')
    ],
    alwaysTokens: 0,
    tokenLimit: 100000,
    trashCount: 0,
    proposalCount: 0
};

function page(versionNo = 1): WikiPage {
    return {
        idPage: 40,
        idSpace: 2,
        idParent: 50,
        slug: 'setup',
        title: 'Setup',
        summary: '',
        body: 'Text',
        agentAccess: WikiAgentAccess.OnDemand,
        rank: 'a',
        versionNo,
        deletedAt: null,
        createAt: '2026-10-08T10:00:00Z',
        updateAt: '2026-10-08T10:00:00Z',
        createBy: 1,
        updateBy: 1
    };
}

function pageView(): WikiPageView {
    return {
        page: page(),
        spaceKind: WikiSpaceKind.Project,
        canEdit: true,
        canManage: true,
        backlinks: { items: [], total: 0 },
        issues: { items: [], total: 0 },
        links: [],
        draft: null
    };
}

interface Rendered {
    readonly fixture: ComponentFixture<WikiEditPage>;
    readonly page: WikiEditPage;
    readonly host: HTMLElement;
    readonly update$: ReturnType<typeof vi.fn>;
}

async function render(
    options: { idProposal?: number; update$?: () => Observable<unknown> } = {}
): Promise<Rendered> {
    const update$ = vi.fn(options.update$ ?? ((): Observable<unknown> => new Subject()));
    await TestBed.configureTestingModule({
        declarations: [
            WikiEditPage,
            WikiEditorComponent,
            WikiConflictComponent,
            WikiTablePickerComponent,
            IssueLinkPickerComponent,
            WikiMermaidDirective,
            WikiPlantUmlDirective,
            AttachmentRenderDirective
        ],
        imports: [
            MarkdownModule.forRoot(),
            TranslateModule.forRoot(),
            FormsModule,
            UiModule,
            TablerIconStub,
            AttachmentLightboxStub
        ],
        providers: [
            {
                provide: ActivatedRoute,
                useValue: {
                    snapshot: {
                        data: { isCreate: false },
                        paramMap: convertToParamMap({
                            idProject: '7',
                            space: 'project',
                            slug: 'setup'
                        }),
                        queryParamMap: convertToParamMap(
                            options.idProposal ? { proposal: String(options.idProposal) } : {}
                        )
                    }
                }
            },
            {
                provide: WikiApi,
                useValue: {
                    update$,
                    loadOne$: () => of(pageView()),
                    loadProposal$: (): Observable<unknown> => new Subject(),
                    saveDraft$: vi.fn(() => EMPTY),
                    deleteDraft$: vi.fn(() => EMPTY),
                    heartbeat$: vi.fn(() => of([])),
                    leave$: vi.fn(() => EMPTY)
                }
            },
            {
                provide: WikiTreeStore,
                useValue: {
                    tree: () => tree,
                    sharedSpace: () => sharedSpace,
                    projectSpace: () => projectSpace,
                    reload: () => undefined
                }
            },
            { provide: AuthStore, useValue: { user: () => ({ idUser: 1 }) } },
            { provide: NoticeService, useValue: { wikiPage$: EMPTY } },
            { provide: ProjectMemberStore, useValue: { usersMap$: of(new Map()) } },
            { provide: IssueLinkApi, useValue: { load$: (): Observable<unknown> => of([]) } },
            {
                provide: AttachmentApi,
                useValue: {
                    download$: (): Observable<Blob> => of(new Blob(['x'])),
                    upload$: (): Observable<never> => new Subject()
                }
            }
        ]
    }).compileComponents();
    const fixture = TestBed.createComponent(WikiEditPage);
    const host = fixture.nativeElement as HTMLElement;
    host.style.display = 'block';
    host.style.width = '1280px';
    host.style.height = '720px';
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, page: fixture.componentInstance, host, update$ };
}

function parentField(host: HTMLElement): HTMLElement | null {
    return host.querySelector<HTMLElement>('[data-testid="wiki-edit-parent"]');
}

function parentTrigger(host: HTMLElement): HTMLElement {
    return parentField(host)!.querySelector<HTMLElement>('.ui-select-trigger')!;
}

function openParentOptions(rendered: Rendered): string[] {
    parentTrigger(rendered.host).click();
    rendered.fixture.detectChanges();
    return Array.from(document.querySelectorAll<HTMLElement>('.ui-select-panel__option')).map(
        option => option.textContent?.trim() ?? ''
    );
}

function pickParent(rendered: Rendered, label: string): void {
    openParentOptions(rendered);
    const option = Array.from(
        document.querySelectorAll<HTMLElement>('.ui-select-panel__option')
    ).find(candidate => candidate.textContent?.trim() === label);
    if (!option) {
        throw new Error(`missing parent option ${label}`);
    }
    option.click();
    rendered.fixture.detectChanges();
}

function save(rendered: Rendered): void {
    rendered.host.querySelector<HTMLButtonElement>('[data-testid="wiki-save"] button')!.click();
    rendered.fixture.detectChanges();
}

function lastRequest(update$: ReturnType<typeof vi.fn>): Record<string, unknown> {
    return update$.mock.lastCall![1] as Record<string, unknown>;
}

describe('WikiEditPage parent', () => {
    it('shows the current parent and offers neither the page nor its subpages', async () => {
        const rendered = await render();

        expect(parentTrigger(rendered.host).textContent).toContain('Other');
        expect(openParentOptions(rendered)).toEqual(['WIKI.MOVE.ROOT', 'Other', 'Deep']);
    });

    it('saves without a parent when the field was not changed', async () => {
        const rendered = await render();

        save(rendered);

        expect(rendered.update$).toHaveBeenCalledTimes(1);
        expect(lastRequest(rendered.update$)).not.toHaveProperty('parent');
    });

    it('saves the new parent, and null for the top level', async () => {
        const first = await render();
        pickParent(first, 'Deep');
        save(first);
        expect(lastRequest(first.update$)['parent']).toEqual({ idParent: 51 });

        TestBed.resetTestingModule();
        const second = await render();
        pickParent(second, 'WIKI.MOVE.ROOT');
        save(second);
        expect(lastRequest(second.update$)['parent']).toEqual({ idParent: null });
    });

    it('hides the field while a proposal is resolved', async () => {
        const rendered = await render({ idProposal: 9 });

        expect(parentField(rendered.host)).toBeNull();
    });

    it('asks before leaving with a changed parent and lets an unchanged one go', async () => {
        const rendered = await render();
        const decisions: boolean[] = [];

        rendered.page.confirmLeave$().subscribe(decision => decisions.push(decision));
        expect(decisions).toEqual([true]);

        pickParent(rendered, 'Deep');
        rendered.page.confirmLeave$().subscribe(decision => decisions.push(decision));
        rendered.fixture.detectChanges();
        expect(decisions).toEqual([true]);
        const stay = document.querySelector<HTMLElement>('[data-testid="wiki-leave-stay"] button')!;
        stay.click();
        expect(decisions).toEqual([true, false]);
    });

    it('sends the parent again when saving after a conflict', async () => {
        const conflict = {
            status: 409,
            error: {
                current: { ...page(2), updateBy: 2 },
                title: 'Setup',
                summary: '',
                agentAccess: WikiAgentAccess.OnDemand,
                merge: {
                    chunks: [
                        {
                            kind: WikiMergeChunkKind.Conflict,
                            base: ['a'],
                            mine: ['b'],
                            theirs: ['c']
                        }
                    ],
                    conflicts: 1
                }
            }
        };
        let calls = 0;
        const rendered = await render({
            update$: (): Observable<unknown> =>
                ++calls === 1 ? throwError(() => conflict) : new Subject()
        });
        pickParent(rendered, 'Deep');
        save(rendered);

        rendered.host
            .querySelector<HTMLElement>('[data-testid="wiki-conflict-mine"] button')!
            .click();
        rendered.fixture.detectChanges();
        rendered.host
            .querySelector<HTMLElement>('[data-testid="wiki-conflict-save"] button')!
            .click();
        rendered.fixture.detectChanges();

        expect(rendered.update$).toHaveBeenCalledTimes(2);
        expect(lastRequest(rendered.update$)).toMatchObject({
            baseVersion: 2,
            parent: { idParent: 51 }
        });
    });
});
