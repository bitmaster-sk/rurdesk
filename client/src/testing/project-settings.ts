import { Provider, Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { provideRouter, Router, RouteReuseStrategy } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateLoader, TranslateModule } from '@ngx-translate/core';
import { BehaviorSubject, Observable, of } from 'rxjs';
import { page } from 'vitest/browser';
import { AgentRunApi } from 'src/app/agent/api/agent-run.api.service';
import { AgentStage } from 'src/app/agent/model/agent-stage.enum';
import { ProjectRouteReuseStrategy } from 'src/app/core/project-route-reuse-strategy';
import { ToastNotificationService } from 'src/app/core/toast-notification.service';
import { CustomFieldApi } from 'src/app/custom-field/api/custom-field.api.service';
import { CustomFieldStore } from 'src/app/custom-field/store/custom-field.store';
import { IssueTypeApi } from 'src/app/issue-type/api/issue-type.api.service';
import { IssueTypeStore } from 'src/app/issue-type/store/issue-type.store';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { GitIntegrationApi } from 'src/app/project/api/git-integration.api.service';
import { ProjectMemberApi } from 'src/app/project/api/project-member.api.service';
import { ProjectSkillApi } from 'src/app/project/api/project-skill.api.service';
import { WorkflowEventMapApi } from 'src/app/project/api/workflow-event-map.api.service';
import { HostType } from 'src/app/project/model/git-integration.model';
import { Project } from 'src/app/project/model/project.model';
import { ProjectModule } from 'src/app/project/project.module';
import { ProjectStore } from 'src/app/project/project.store';
import { AclStore } from 'src/app/project/store/acl.store';
import { SeverityApi } from 'src/app/severity/api/severity.api.service';
import { SeverityStore } from 'src/app/severity/store/severity.store';
import { SkillApi } from 'src/app/shared/api/skill.api.service';
import { Role } from 'src/app/shared/constants/role.enum';
import { StateApi } from 'src/app/state/api/state.api.service';
import { StateStore } from 'src/app/state/store/state.store';
import { TagStore } from 'src/app/tag/store/tag.store';
import { TeamApi } from 'src/app/team/api/team.api.service';
import { UserApi } from 'src/app/user/api/user.api.service';
import en from 'src/assets/i18n/en.json';

/** The real panels of the project settings with long texts in every list. */
export abstract class ProjectSettingsBed {
    public static readonly LONG =
        'Waiting for the customer and for an_unbreakable_identifier_of_the_external_system';

    public static readonly PROJECT: Project = {
        idProject: 10,
        name: ProjectSettingsBed.LONG,
        color: '#000',
        idStateDefault: 1,
        idSeverityDefault: 1,
        idIssueTypeDefault: 1
    };

    public static configure(overrides: Provider[] = []): void {
        TestBed.configureTestingModule({
            imports: [
                ProjectModule,
                TranslateModule.forRoot({
                    lang: 'en',
                    loader: {
                        provide: TranslateLoader,
                        useValue: { getTranslation: () => of(en) }
                    }
                })
            ],
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                provideRouter([]),
                provideLocationMocks(),
                { provide: RouteReuseStrategy, useClass: ProjectRouteReuseStrategy },
                ...ProjectSettingsBed.providers(),
                ...overrides
            ]
        });
        TestBed.inject(AclStore).setRole(Role.Owner);
    }

    /** Renders one panel in a window of the given width. */
    public static async render<T>(
        component: Type<T>,
        width: number,
        overrides: Provider[] = []
    ): Promise<ComponentFixture<T>> {
        await page.viewport(width, 844);
        ProjectSettingsBed.configure(overrides);
        const fixture = TestBed.createComponent(component);
        fixture.componentRef.setInput('project', ProjectSettingsBed.PROJECT);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return fixture;
    }

    /** Opens an address of the settings through the real routes, in a window of the given size. */
    public static async open(
        url: string,
        width: number,
        overrides: Provider[] = []
    ): Promise<RouterTestingHarness> {
        await page.viewport(width, 700);
        ProjectSettingsBed.configure(overrides);
        const harness = await RouterTestingHarness.create();
        const root: HTMLElement = harness.fixture.nativeElement;
        root.style.cssText = 'display: block; height: 700px';
        TestBed.inject(Router).setUpLocationChangeListener();
        await harness.navigateByUrl(url);
        await harness.fixture.whenStable();
        return harness;
    }

    private static providers(): Provider[] {
        const { LONG, PROJECT } = ProjectSettingsBed;
        const inProject = { idProject: PROJECT.idProject, protected: false };
        const states = [
            { ...inProject, idState: 1, name: 'To Do', start: true, final: false, orderRank: 1 },
            { ...inProject, idState: 2, name: LONG, start: false, final: false, orderRank: 2 },
            { ...inProject, idState: 3, name: 'Done', start: false, final: true, orderRank: 3 }
        ];
        const severities = [
            { ...inProject, idSeverity: 1, title: 'Blocker', color: '#f00', orderRank: 1 },
            { ...inProject, idSeverity: 2, title: LONG, color: '#0f0', orderRank: 2 }
        ];
        const types = [
            { ...inProject, idIssueType: 1, name: 'Bug', orderRank: 1 },
            { ...inProject, idIssueType: 2, name: LONG, orderRank: 2 }
        ];
        const tags = [
            { ...inProject, idTag: 1, name: 'next', color: '#f00', orderRank: 1, issueCount: 12 },
            { ...inProject, idTag: 2, name: LONG, color: '#0f0', orderRank: 2, issueCount: 0 }
        ];
        const field = {
            ...inProject,
            fieldType: 'text',
            isRequired: true,
            requiredSince: null,
            defaultValue: null,
            options: []
        };
        const fields = [
            { ...field, idCustomField: 1, name: LONG, key: LONG, orderRank: 1, archivedAt: null },
            {
                ...field,
                idCustomField: 2,
                name: 'Old',
                key: 'old',
                orderRank: 2,
                archivedAt: '2026-01-01'
            }
        ];
        const user = { email: '', colorAvatarBg: '#ccc', isDirect: true, idsTeams: [] };
        const members = {
            users: [
                { ...user, idUser: 1, name: 'Ada', role: Role.Owner },
                { ...user, idUser: 2, name: LONG, role: Role.Member, idsTeams: [1] },
                {
                    ...user,
                    idUser: 3,
                    name: 'Zoe',
                    role: Role.Viewer,
                    isDirect: false,
                    idsTeams: [1]
                }
            ],
            teams: [{ idTeam: 1, name: LONG, color: '#00f', role: Role.Member, memberCount: 4 }]
        };
        const integration = {
            idGitIntegration: 1,
            idProject: PROJECT.idProject,
            name: LONG,
            hostType: HostType.GitHub,
            baseUrl: 'https://github.com',
            repoPath: `owner/${LONG}`,
            baseBranch: null,
            createdAt: '',
            updatedAt: ''
        };
        const skills = [
            { idSkill: 1, name: 'House style', description: LONG, isBuiltin: false, content: '' }
        ];
        const kinds = [
            {
                name: 'issue',
                stages: [
                    { name: AgentStage.Brainstorming, hasSkills: true },
                    { name: AgentStage.Design, hasSkills: true },
                    { name: AgentStage.ImplementationPlan, hasSkills: true },
                    { name: AgentStage.Implementation, hasSkills: true }
                ]
            },
            { name: 'release_notes', stages: [{ name: AgentStage.ReleaseNotes, hasSkills: true }] }
        ];
        const always = (value: unknown) => (): Observable<unknown> => of(value);
        return [
            {
                provide: ProjectStore,
                useValue: {
                    project$: new BehaviorSubject(PROJECT),
                    load: vi.fn(),
                    update: always(PROJECT)
                }
            },
            { provide: ToastNotificationService, useValue: { showError: vi.fn() } },
            { provide: StateApi, useValue: { load$: always(states) } },
            {
                provide: StateStore,
                useValue: { load: vi.fn(), states$: of(states), statesByProject$: always(states) }
            },
            { provide: SeverityApi, useValue: { load$: always(severities) } },
            { provide: SeverityStore, useValue: { load: vi.fn() } },
            { provide: IssueTypeApi, useValue: { load$: always(types) } },
            { provide: IssueTypeStore, useValue: { load: vi.fn() } },
            { provide: TagStore, useValue: { load: vi.fn(), tagsByProject$: always(tags) } },
            { provide: CustomFieldApi, useValue: {} },
            {
                provide: CustomFieldStore,
                useValue: { load: vi.fn(), customFieldsByProject$: always(fields) }
            },
            {
                provide: ProjectMemberApi,
                useValue: {
                    load$: vi.fn().mockImplementation(always(members)),
                    loadUserRole$: always({ role: Role.Owner })
                }
            },
            {
                provide: ProjectMemberStore,
                useValue: { load: vi.fn(), users$: of([]), members$: of([]) }
            },
            { provide: UserApi, useValue: { load$: always([]) } },
            { provide: TeamApi, useValue: { load$: always([]) } },
            { provide: GitIntegrationApi, useValue: { load$: always([integration]) } },
            {
                provide: WorkflowEventMapApi,
                useValue: {
                    load$: always([{ event: 'done', idState: 3 }]),
                    replace$: vi.fn().mockReturnValue(of([]))
                }
            },
            { provide: SkillApi, useValue: { load$: always(skills) } },
            { provide: AgentRunApi, useValue: { loadRunKinds$: always(kinds) } },
            {
                provide: ProjectSkillApi,
                useValue: { load$: always([]), replace$: vi.fn().mockReturnValue(of([])) }
            }
        ];
    }
}
