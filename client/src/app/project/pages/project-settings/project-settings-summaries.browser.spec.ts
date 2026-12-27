import { Provider, Signal, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { page } from 'vitest/browser';
import { CustomFieldStore } from 'src/app/custom-field/store/custom-field.store';
import { ProjectCustomFieldComponent } from 'src/app/custom-field/components/project-custom-field/project-custom-field.component';
import { IssueTypeApi } from 'src/app/issue-type/api/issue-type.api.service';
import { ProjectIssueTypeComponent } from 'src/app/issue-type/components/project-issue-type/project-issue-type.component';
import { SeverityApi } from 'src/app/severity/api/severity.api.service';
import { ProjectSeverityComponent } from 'src/app/severity/components/project-severity/project-severity.component';
import { SkillApi } from 'src/app/shared/api/skill.api.service';
import { Role } from 'src/app/shared/constants/role.enum';
import { StateApi } from 'src/app/state/api/state.api.service';
import { ProjectStateComponent } from 'src/app/state/components/project-state/project-state.component';
import { ProjectTagComponent } from 'src/app/tag/components/project-tag/project-tag.component';
import { TagStore } from 'src/app/tag/store/tag.store';
import { ProjectSettingsBed } from 'src/testing/project-settings';
import { GitIntegrationApi } from '../../api/git-integration.api.service';
import { ProjectMemberApi } from '../../api/project-member.api.service';
import { WorkflowEventMapApi } from '../../api/workflow-event-map.api.service';
import { AgentSkillMatrixComponent } from '../../components/agent-skill-matrix/agent-skill-matrix.component';
import { GitIntegrationListComponent } from '../../components/git-integration-list/git-integration-list.component';
import { ProjectMembersComponent } from '../../components/project-members/project-members.component';
import { WorkflowEventStateMapComponent } from '../../components/workflow-event-state-map/workflow-event-state-map.component';

interface SummaryCase {
    panel: Type<{ summary: Signal<string | null> }>;
    api: Provider;
    loaded: Subject<unknown>;
    before: unknown;
    after: unknown;
    summaries: [string, string];
}

function summaryCase(
    panel: SummaryCase['panel'],
    api: Type<unknown>,
    method: string,
    [before, after]: [unknown, unknown],
    summaries: [string, string]
): SummaryCase {
    const loaded = new Subject<unknown>();
    const useValue = { load: vi.fn(), load$: () => loaded, [method]: () => loaded };
    return { panel, api: { provide: api, useValue }, loaded, before, after, summaries };
}

describe('Summaries of the project settings (browser)', () => {
    const item = { idProject: 10, name: 'A', title: 'A', color: '#000', orderRank: 1 };
    const field = { ...item, fieldType: 'text', key: 'a', archivedAt: null };
    const user = { idUser: 1, name: 'A', role: Role.Owner, isDirect: true, idsTeams: [] };
    const team = { idTeam: 1, name: 'T', color: '#000', role: Role.Member, memberCount: 1 };

    const cases: [string, () => SummaryCase][] = [
        [
            'states',
            () =>
                summaryCase(
                    ProjectStateComponent,
                    StateApi,
                    'load$',
                    [[{ ...item, idState: 1 }], []],
                    ['1', '0']
                )
        ],
        [
            'severities',
            () =>
                summaryCase(
                    ProjectSeverityComponent,
                    SeverityApi,
                    'load$',
                    [[{ ...item, idSeverity: 1 }], []],
                    ['1', '0']
                )
        ],
        [
            'types',
            () =>
                summaryCase(
                    ProjectIssueTypeComponent,
                    IssueTypeApi,
                    'load$',
                    [[{ ...item, idIssueType: 1 }], []],
                    ['1', '0']
                )
        ],
        [
            'tags',
            () =>
                summaryCase(
                    ProjectTagComponent,
                    TagStore,
                    'tagsByProject$',
                    [[{ ...item, idTag: 1 }], []],
                    ['1', '0']
                )
        ],
        [
            'custom fields without the archived ones',
            () =>
                summaryCase(
                    ProjectCustomFieldComponent,
                    CustomFieldStore,
                    'customFieldsByProject$',
                    [
                        [
                            { ...field, idCustomField: 1 },
                            { ...field, idCustomField: 2, archivedAt: '2026-01-01' }
                        ],
                        []
                    ],
                    ['1', '0']
                )
        ],
        [
            'members',
            () =>
                summaryCase(
                    ProjectMembersComponent,
                    ProjectMemberApi,
                    'load$',
                    [
                        { users: [user, { ...user, idUser: 2 }], teams: [team] },
                        { users: [user], teams: [] }
                    ],
                    ['2 users, 1 team', '1 user, 0 teams']
                )
        ],
        [
            'git',
            () =>
                summaryCase(
                    GitIntegrationListComponent,
                    GitIntegrationApi,
                    'load$',
                    [[{ idGitIntegration: 1, name: 'A', hostType: 'github' }], []],
                    ['GitHub', 'None']
                )
        ],
        [
            'automatic state changes',
            () =>
                summaryCase(
                    WorkflowEventStateMapComponent,
                    WorkflowEventMapApi,
                    'load$',
                    [[{ event: 'done', idState: 3 }], []],
                    ['1 of 8', '0 of 8']
                )
        ]
    ];

    afterEach(() => page.viewport(1280, 800));

    it.each(cases)('sums up %s once they are loaded', async (_, create) => {
        const { panel, api, loaded, before, after, summaries } = create();
        const fixture = await ProjectSettingsBed.render(panel, 390, [api]);
        const { summary } = fixture.componentInstance;
        expect(summary()).toBeNull();

        loaded.next(before);
        expect(summary()).toBe(summaries[0]);

        loaded.next(after);
        expect(summary()).toBe(summaries[1]);
    });

    it('sums up the agent skills', async () => {
        const { api, loaded } = summaryCase(
            AgentSkillMatrixComponent,
            SkillApi,
            'load$',
            [[], []],
            ['', '']
        );
        const fixture = await ProjectSettingsBed.render(AgentSkillMatrixComponent, 390, [api]);
        expect(fixture.componentInstance.summary()).toBeNull();

        loaded.next([{ idSkill: 1, name: 'A', description: '' }]);
        loaded.complete();

        expect(fixture.componentInstance.summary()).toBe('1');
    });

    it.each([
        ['automatic state changes', WorkflowEventStateMapComponent, WorkflowEventMapApi],
        ['agent skills', AgentSkillMatrixComponent, SkillApi]
    ] as [string, SummaryCase['panel'], Type<unknown>][])(
        'has no summary of the %s that failed to load',
        async (_, panel, token) => {
            const { api, loaded } = summaryCase(panel, token, 'load$', [[], []], ['', '']);
            const fixture = await ProjectSettingsBed.render(panel, 390, [api]);

            loaded.error(new Error('offline'));

            expect(fixture.componentInstance.summary()).toBeNull();
        }
    );

    it('counts a mapping picked in the panel', async () => {
        const fixture = await ProjectSettingsBed.render(WorkflowEventStateMapComponent, 390);
        const { componentInstance } = fixture;
        expect(componentInstance.summary()).toBe('1 of 8');

        componentInstance.getMappingControl(1).setValue(2);

        expect(TestBed.inject(WorkflowEventMapApi).replace$).toHaveBeenCalled();
        expect(componentInstance.summary()).toBe('2 of 8');
    });
});
