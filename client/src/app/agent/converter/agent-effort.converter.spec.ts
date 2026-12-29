import { describe, expect, it } from 'vitest';
import { AGENT_EFFORTS } from '../constants/agent-effort.constants';
import { AgentEffortChoices } from '../model/agent-effort-choices.model';
import { AgentEffortConverter } from './agent-effort.converter';
import { AgentEffortOrigin } from '../entity/agent-effort.entity';
import { AgentEffort, AgentEffortSource } from '../model/agent-effort.enum';
import { AgentDefaultsByStage } from '../model/agent-stage-options.model';
import { AgentStage } from '../model/agent-stage.enum';

const defaults: AgentDefaultsByStage = {
    [AgentStage.Brainstorming]: {
        maxTurns: 250,
        effort: { effort: AgentEffort.High, source: AgentEffortSource.Agent }
    },
    [AgentStage.Design]: {
        maxTurns: 250,
        effort: { effort: null, source: AgentEffortSource.Model }
    },
    [AgentStage.Implementation]: {
        maxTurns: 500,
        effort: { effort: null, source: AgentEffortSource.Model }
    }
};

describe('AgentEffortConverter.toInherited', () => {
    it('takes the run effort before any agent default', () => {
        expect(
            AgentEffortConverter.toInherited(AgentStage.Design, AgentEffort.Low, defaults, 'Kimi')
        ).toEqual({ effort: AgentEffort.Low, origin: AgentEffortOrigin.Run, agentName: null });
    });

    it('takes the default of that stage', () => {
        expect(
            AgentEffortConverter.toInherited(AgentStage.Brainstorming, null, defaults, 'Kimi')
        ).toEqual({ effort: AgentEffort.High, origin: AgentEffortOrigin.Agent, agentName: 'Kimi' });
        expect(
            AgentEffortConverter.toInherited(AgentStage.Implementation, null, defaults, 'Kimi')
        ).toEqual({ effort: null, origin: AgentEffortOrigin.Model, agentName: 'Kimi' });
    });

    it('knows nothing before the defaults are loaded', () => {
        expect(AgentEffortConverter.toInherited(AgentStage.Design, null, null, 'Kimi')).toBeNull();
        expect(
            AgentEffortConverter.toInherited(AgentStage.ReleaseNotes, null, defaults, 'Kimi')
        ).toBeNull();
    });
});

describe('AgentEffortConverter.isThinkingSupported', () => {
    const efforts: AgentEffortChoices = { effortsByModel: { 'openai/gpt-4o': [] } };

    it('is false for a model without levels', () => {
        expect(AgentEffortConverter.isThinkingSupported('openai/gpt-4o', efforts)).toBe(false);
    });

    it('is true for an unknown model and when no model is known yet', () => {
        expect(AgentEffortConverter.isThinkingSupported('ollama/qwen3:8b', efforts)).toBe(true);
        expect(AgentEffortConverter.isThinkingSupported(null, efforts)).toBe(true);
    });
});

// The same cases as TestResolveEffort in the API, which decides what is sent to the model.
describe('AgentEffortConverter.levels', () => {
    const efforts: AgentEffortChoices = {
        effortsByModel: {
            'openai/glm-5.3': [AgentEffort.Low, AgentEffort.High, AgentEffort.Max],
            'openai/gpt-4o': []
        }
    };

    it('offers the levels the model has', () => {
        expect(AgentEffortConverter.levels('openai/glm-5.3', efforts)).toEqual([
            AgentEffort.Low,
            AgentEffort.High,
            AgentEffort.Max
        ]);
    });

    it('offers nothing when the model has no level to choose or does not think', () => {
        expect(AgentEffortConverter.levels('openai/gpt-4o', efforts)).toEqual([]);
    });

    it('offers every level when the model or its levels are unknown', () => {
        expect(AgentEffortConverter.levels('ollama/qwen3:8b', efforts)).toEqual(AGENT_EFFORTS);
        expect(AgentEffortConverter.levels(null, efforts)).toEqual(AGENT_EFFORTS);
        expect(AgentEffortConverter.levels('openai/glm-5.3', null)).toEqual(AGENT_EFFORTS);
    });

    it('keeps a choice only when the model has it', () => {
        const levels = AgentEffortConverter.levels('openai/glm-5.3', efforts);

        expect(AgentEffortConverter.toOffered(AgentEffort.High, levels)).toBe(AgentEffort.High);
        expect(AgentEffortConverter.toOffered(AgentEffort.Medium, levels)).toBeNull();
        expect(AgentEffortConverter.toOffered(null, levels)).toBeNull();
    });
});

describe('AgentEffortConverter.toHintKey', () => {
    it('says the model decides when it lacks the inherited level', () => {
        const hint = (origin: AgentEffortOrigin) =>
            AgentEffortConverter.toHintKey(
                { effort: AgentEffort.Medium, origin, agentName: 'Kimi' },
                [AgentEffort.High]
            );

        expect(hint(AgentEffortOrigin.Run)).toBe('AGENT_EFFORT.UNAVAILABLE_FROM_RUN');
        expect(hint(AgentEffortOrigin.Agent)).toBe('AGENT_EFFORT.UNAVAILABLE_FROM_AGENT');
    });

    it('names where an inherited effort comes from', () => {
        const hint = (origin: AgentEffortOrigin) =>
            AgentEffortConverter.toHintKey({ effort: AgentEffort.High, origin, agentName: 'Kimi' });

        expect(hint(AgentEffortOrigin.Run)).toBe('AGENT_EFFORT.DEFAULT_FROM_RUN');
        expect(hint(AgentEffortOrigin.Agent)).toBe('AGENT_EFFORT.DEFAULT_FROM_AGENT');
    });

    it('leaves the effort to the model when nothing sets one', () => {
        expect(
            AgentEffortConverter.toHintKey({
                effort: null,
                origin: AgentEffortOrigin.Model,
                agentName: 'Kimi'
            })
        ).toBe('AGENT_EFFORT.DEFAULT_FROM_MODEL');
    });
});
