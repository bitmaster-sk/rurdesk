import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { Fixtures } from 'src/testing/fixtures';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunApi } from '../../../agent/api/agent-run.api.service';
import { AgentStage } from '../../../agent/model/agent-stage.enum';
import { RunKind } from '../../../agent/model/run-kind.model';
import { ToastNotificationService } from '../../../core/toast-notification.service';
import { SkillApi } from '../../../shared/api/skill.api.service';
import { Skill } from '../../../shared/model/skill.model';
import { ProjectSkill } from '../../model/project-skill.model';
import { UiSaveState } from '../../../ui/components/save-status/save-status-chip.component';
import { ProjectSkillApi } from '../../api/project-skill.api.service';
import { Project } from '../../model/project.model';
import { AgentSkillMatrixComponent } from './agent-skill-matrix.component';
import { page } from 'vitest/browser';
import { isShown, overflowing, tableRows, textLines } from 'src/testing/layout';
import { ProjectSettingsBed } from 'src/testing/project-settings';
import { smallTargets } from 'src/testing/touch';
import 'src/styles.scss';
import 'src/tailwind.css';

const SKILLS: Skill[] = [
    Fixtures.skill({ idSkill: 1, name: 'Verification rules' }),
    Fixtures.skill({ idSkill: 2, name: 'House style', isBuiltin: false })
];
const SAVED: ProjectSkill[] = [{ idProject: 7, idSkill: 1, stage: AgentStage.Implementation }];
const PROJECT: Project = { idProject: 7, name: 'p', color: '#123456' };
const RUN_KINDS: RunKind[] = [
    {
        name: 'issue',
        stages: [
            { name: AgentStage.Pickup, hasSkills: false },
            { name: AgentStage.Brainstorming, hasSkills: true },
            { name: AgentStage.Design, hasSkills: true },
            { name: AgentStage.ImplementationPlan, hasSkills: true },
            { name: AgentStage.Implementation, hasSkills: true }
        ]
    },
    {
        name: 'release_notes',
        stages: [
            { name: AgentStage.Pickup, hasSkills: false },
            { name: AgentStage.ReleaseNotes, hasSkills: true }
        ]
    }
];

abstract class Dom {
    public static cell(fixture: { nativeElement: HTMLElement }, key: string): HTMLElement {
        return fixture.nativeElement.querySelector(`[data-cell="${key}"]`) as HTMLElement;
    }
}

describe('AgentSkillMatrixComponent (browser)', () => {
    let skillApi: { load$: ReturnType<typeof vi.fn> };
    let projectSkillApi: {
        load$: ReturnType<typeof vi.fn>;
        replace$: ReturnType<typeof vi.fn>;
    };
    let toast: { showError: ReturnType<typeof vi.fn> };
    let agentRunApi: { loadRunKinds$: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        skillApi = { load$: vi.fn().mockReturnValue(of(SKILLS)) };
        projectSkillApi = {
            load$: vi.fn().mockReturnValue(of(SAVED)),
            replace$: vi.fn().mockReturnValue(of(SAVED))
        };
        toast = { showError: vi.fn() };
        agentRunApi = { loadRunKinds$: vi.fn().mockReturnValue(of(RUN_KINDS)) };
    });

    async function setup() {
        await TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot()],
            declarations: [AgentSkillMatrixComponent],
            providers: [
                { provide: SkillApi, useValue: skillApi },
                { provide: ProjectSkillApi, useValue: projectSkillApi },
                { provide: ToastNotificationService, useValue: toast },
                { provide: AgentRunApi, useValue: agentRunApi }
            ]
        })
            .overrideComponent(AgentSkillMatrixComponent, {
                set: {
                    template: `
                        @for (kind of kindColumns(); track kind.label) {
                            <span class="kind" [attr.data-stages]="kind.stages.join(',')">{{ kind.label }}</span>
                        }
                        @for (skill of skills(); track skill.idSkill) {
                            <div class="row">
                                <span class="name">{{ skill.name }}</span>
                                @for (stage of stages(); track stage) {
                                    <button
                                        class="cell"
                                        [class.on]="isEnabled(skill.idSkill, stage)"
                                        [attr.data-cell]="skill.idSkill + ':' + stage"
                                        (click)="onToggle(skill.idSkill, stage)"
                                    ></button>
                                }
                                <span class="status">{{ rowSaveStatus(skill.idSkill) }}</span>
                            </div>
                        }
                    `
                }
            })
            .compileComponents();

        const fixture = TestBed.createComponent(AgentSkillMatrixComponent);
        fixture.componentRef.setInput('project', PROJECT);
        fixture.detectChanges();
        return fixture;
    }

    it('renders a row per skill with one cell per non-pickup stage of every run kind', async () => {
        const fixture = await setup();

        expect(fixture.nativeElement.querySelectorAll('.row').length).toBe(2);
        expect(
            fixture.nativeElement.querySelectorAll('.row')[0].querySelectorAll('.cell').length
        ).toBe(5);
        expect(Dom.cell(fixture, '1:release_notes')).not.toBeNull();
    });

    it('groups the stage columns under their run kind', async () => {
        const fixture = await setup();

        const kinds = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.kind'));
        expect(kinds.map(kind => kind.textContent)).toEqual([
            'AGENT.RUN_KIND.ISSUE',
            'AGENT.RUN_KIND.RELEASE_NOTES'
        ]);
        expect(kinds[1].dataset['stages']).toBe('release_notes');
    });

    it('pre-checks the cells the project already has enabled', async () => {
        const fixture = await setup();

        expect(Dom.cell(fixture, '1:implementation').classList).toContain('on');
        expect(Dom.cell(fixture, '1:design').classList).not.toContain('on');
        expect(Dom.cell(fixture, '2:implementation').classList).not.toContain('on');
    });

    it('toggling a cell sends the full matrix and flips the row status to saved', async () => {
        const fixture = await setup();

        Dom.cell(fixture, '2:design').click();
        fixture.detectChanges();

        expect(projectSkillApi.replace$).toHaveBeenCalledTimes(1);
        const [idProject, entries] = projectSkillApi.replace$.mock.calls[0];
        expect(idProject).toBe(7);
        expect(entries).toEqual(
            expect.arrayContaining([
                { idSkill: 1, stage: 'implementation' },
                { idSkill: 2, stage: 'design' }
            ])
        );
        expect(fixture.nativeElement.querySelectorAll('.status')[1].textContent).toBe(
            UiSaveState.Saved
        );
    });

    it('unchecking removes the cell from the saved matrix', async () => {
        const fixture = await setup();

        Dom.cell(fixture, '1:implementation').click();
        fixture.detectChanges();

        expect(projectSkillApi.replace$).toHaveBeenCalledWith(7, []);
        expect(Dom.cell(fixture, '1:implementation').classList).not.toContain('on');
    });

    it('a failed save flips the row to error and toasts', async () => {
        projectSkillApi.replace$ = vi.fn().mockReturnValue(throwError(() => new Error('nope')));
        const fixture = await setup();

        Dom.cell(fixture, '2:design').click();
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelectorAll('.status')[1].textContent).toBe(
            UiSaveState.Error
        );
        expect(toast.showError).toHaveBeenCalledWith('AGENT.SKILLS.SAVE_ERROR');
    });
});

describe('AgentSkillMatrixComponent layout (browser)', () => {
    const { LONG } = ProjectSettingsBed;

    async function render(width: number): Promise<HTMLElement> {
        return (await ProjectSettingsBed.render(AgentSkillMatrixComponent, width)).nativeElement;
    }

    afterEach(() => page.viewport(1280, 800));

    it.each([320, 390, 768])('fits the screen at %ipx', async width => {
        const root = await render(width);

        expect(overflowing(root)).toEqual([]);
        expect(isShown(root.querySelector('thead'))).toBe(false);
        expect(smallTargets(root, 44)).toEqual([]);
        expect(smallTargets(root, 44, 'label')).toEqual([]);
    });

    it('names the stage next to its checkbox', async () => {
        expect(textLines(tableRows(await render(390))[0])).toEqual([
            'House style',
            LONG,
            'Brainstorming',
            'Design',
            'Implementation plan',
            'Implementation',
            'Release notes'
        ]);
    });

    it('switches the skill with a tap on the stage', async () => {
        const fixture = await ProjectSettingsBed.render(AgentSkillMatrixComponent, 390);
        const label: HTMLElement = fixture.nativeElement.querySelector('label');

        label.click();
        fixture.detectChanges();

        expect(TestBed.inject(ProjectSkillApi).replace$).toHaveBeenCalledTimes(1);
        expect(label.querySelector('input')!.checked).toBe(true);
    });

    it('keeps the matrix on a desktop', async () => {
        const root = await render(1280);

        expect(isShown(root.querySelector('thead'))).toBe(true);
        expect(textLines(tableRows(root)[0]).join(' ')).toBe(`House style ${LONG}`);
        expect(Array.from(tableRows(root)[0].children).filter(isShown)).toHaveLength(6);
    });
});
