import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { AgentRunApi } from 'src/app/agent/api/agent-run.api.service';
import { AgentStage } from 'src/app/agent/model/agent-stage.enum';
import { AgentEffort } from 'src/app/agent/model/agent-effort.enum';
import { Fixtures } from 'src/testing/fixtures';
import { User } from 'src/app/auth/model/user.model';
import { ProjectSkillApi } from 'src/app/project/api/project-skill.api.service';
import { SkillApi } from 'src/app/shared/api/skill.api.service';
import { describe, expect, it, vi } from 'vitest';
import { StartReleaseAgentReq } from '../../model/release.model';
import { ReleaseAgentFormComponent } from './release-agent-form.component';

const AGENTS: User[] = [
    { idUser: 4, name: 'Bot', email: 'bot@x', colorAvatarBg: '#000', isAgent: true },
    { idUser: 6, name: 'Writer', email: 'w@x', colorAvatarBg: '#000', isAgent: true }
];

async function setup(modelDefault = 'sonnet') {
    await TestBed.configureTestingModule({
        imports: [TranslateModule.forRoot()],
        declarations: [ReleaseAgentFormComponent],
        providers: [
            { provide: SkillApi, useValue: { load$: () => of([]) } },
            {
                provide: ProjectSkillApi,
                useValue: {
                    load$: () =>
                        of([
                            { idSkill: 1, stage: AgentStage.ReleaseNotes },
                            { idSkill: 2, stage: AgentStage.Implementation }
                        ])
                }
            },
            {
                provide: AgentRunApi,
                useValue: {
                    loadAgentsOverview$: () =>
                        of([
                            {
                                idUserAgent: 6,
                                models: ['opus', 'sonnet', 'haiku'],
                                modelDefault,
                                ...Fixtures.agentStageDefaults({
                                    effortsByModel: { opus: [], haiku: [AgentEffort.High] },
                                    defaultsByStage: {
                                        [AgentStage.Design]: Fixtures.stageDefault(90),
                                        [AgentStage.ReleaseNotes]: Fixtures.stageDefault(40)
                                    }
                                })
                            }
                        ])
                }
            }
        ]
    })
        .overrideComponent(ReleaseAgentFormComponent, { set: { template: '' } })
        .compileComponents();
    const fixture = TestBed.createComponent(ReleaseAgentFormComponent);
    fixture.componentRef.setInput('idProject', 3);
    fixture.componentRef.setInput('agents', AGENTS);
    fixture.detectChanges();
    const started = vi.fn<(req: StartReleaseAgentReq) => void>();
    fixture.componentInstance.started.subscribe(started);
    return { form: fixture.componentInstance, started };
}

describe('ReleaseAgentFormComponent', () => {
    it('starts the first agent with the release notes skills of the project', async () => {
        const { form, started } = await setup();

        form['onStart']();

        expect(started).toHaveBeenCalledWith({
            idUserAgent: 4,
            idsSkillByStage: { [AgentStage.ReleaseNotes]: [1] },
            isShortWorkflow: false
        });
    });

    it('sends the model and turns picked for the chosen agent', async () => {
        const { form, started } = await setup();

        form['idUserAgent'].setValue(6);
        form['onModelPicked']('opus');
        form['onMaxTurns'](12);
        form['onSkillToggled'](1);
        form['onStart']();

        expect(form['row']().defaultMaxTurns).toBe(40);
        expect(started).toHaveBeenCalledWith({
            idUserAgent: 6,
            idsSkillByStage: { [AgentStage.ReleaseNotes]: [] },
            isShortWorkflow: false,
            modelByStage: { [AgentStage.ReleaseNotes]: 'opus' },
            maxTurnsByStage: { [AgentStage.ReleaseNotes]: 12 }
        });
    });

    it('fills in the default model of the gateway of the chosen agent', async () => {
        const { form, started } = await setup();

        expect(form['row']().model).toBeNull();
        form['idUserAgent'].setValue(6);
        expect(form['row']().model).toBe('sonnet');
        form['onStart']();

        expect(started).toHaveBeenCalledWith(
            expect.objectContaining({ modelByStage: { [AgentStage.ReleaseNotes]: 'sonnet' } })
        );
    });

    it('sends the thinking effort picked for a model that thinks', async () => {
        const { form, started } = await setup();

        form['idUserAgent'].setValue(6);
        form['onEffortPicked'](AgentEffort.High);
        form['onStart']();

        expect(form['row']().isThinkingSupported).toBe(true);
        expect(started).toHaveBeenCalledWith(
            expect.objectContaining({
                effortByStage: { [AgentStage.ReleaseNotes]: AgentEffort.High }
            })
        );
    });

    it('drops the effort once a model without thinking is picked', async () => {
        const { form, started } = await setup();

        form['idUserAgent'].setValue(6);
        form['onEffortPicked'](AgentEffort.High);
        form['onModelPicked']('opus');
        form['onStart']();

        expect(form['row']().isThinkingSupported).toBe(false);
        expect(form['row']().effort).toBeNull();
        expect(started).toHaveBeenCalledWith(
            expect.not.objectContaining({ effortByStage: expect.anything() })
        );
    });

    it('offers no effort when the cleared model falls back to a default without thinking', async () => {
        const { form, started } = await setup('opus');

        form['idUserAgent'].setValue(6);
        form['onModelPicked'](null);
        form['onEffortPicked'](AgentEffort.High);
        form['onStart']();

        expect(form['row']().isThinkingSupported).toBe(false);
        expect(started).toHaveBeenCalledWith(
            expect.not.objectContaining({ effortByStage: expect.anything() })
        );
    });

    it('drops the effort once a model without that level is picked', async () => {
        const { form, started } = await setup();

        form['idUserAgent'].setValue(6);
        form['onEffortPicked'](AgentEffort.Medium);
        form['onModelPicked']('haiku');
        form['onStart']();

        expect(form['row']().effortLevels).toEqual([AgentEffort.High]);
        expect(form['row']().effort).toBeNull();
        expect(started).toHaveBeenCalledWith(
            expect.not.objectContaining({ effortByStage: expect.anything() })
        );
    });

    it('drops the effort when the model of the newly chosen agent does not have it', async () => {
        const { form } = await setup('haiku');

        form['onEffortPicked'](AgentEffort.Medium);
        form['idUserAgent'].setValue(6);

        expect(form['row']().effort).toBeNull();
    });
});
