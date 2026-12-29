import { AGENT_EFFORTS } from '../constants/agent-effort.constants';
import { AgentEffortInherited, AgentEffortOrigin } from '../entity/agent-effort.entity';
import { AgentEffort, AgentEffortSource } from '../model/agent-effort.enum';
import { AgentEffortChoices } from '../model/agent-effort-choices.model';
import { AgentDefaultsByStage, AgentEffortDefault } from '../model/agent-stage-options.model';
import { AgentStage } from '../model/agent-stage.enum';

export abstract class AgentEffortConverter {
    public static toInherited(
        stage: AgentStage,
        runEffort: AgentEffort | null,
        defaultsByStage: AgentDefaultsByStage | null,
        agentName: string | null
    ): AgentEffortInherited | null {
        if (runEffort) {
            return { effort: runEffort, origin: AgentEffortOrigin.Run, agentName: null };
        }
        const stageDefault = defaultsByStage?.[stage];
        return stageDefault
            ? AgentEffortConverter.toAgentInherited(stageDefault.effort, agentName)
            : null;
    }

    public static toAgentInherited(
        effortDefault: AgentEffortDefault,
        agentName: string | null
    ): AgentEffortInherited {
        return {
            effort: effortDefault.effort,
            origin: AgentEffortConverter.toOrigin(effortDefault.source),
            agentName
        };
    }

    public static toHintKey(
        inherited: AgentEffortInherited,
        levels: readonly AgentEffort[] = AGENT_EFFORTS
    ): string {
        if (!inherited.effort) {
            return 'AGENT_EFFORT.DEFAULT_FROM_MODEL';
        }
        if (!levels.includes(inherited.effort)) {
            return AgentEffortConverter.toUnavailableHintKey(inherited.origin);
        }
        return inherited.origin === AgentEffortOrigin.Run
            ? 'AGENT_EFFORT.DEFAULT_FROM_RUN'
            : 'AGENT_EFFORT.DEFAULT_FROM_AGENT';
    }

    public static isThinkingSupported(
        model: string | null,
        efforts: AgentEffortChoices | null
    ): boolean {
        return AgentEffortConverter.levels(model, efforts).length > 0;
    }

    /** The levels a model offers; every level when the model or its levels are unknown. */
    public static levels(
        model: string | null,
        efforts: AgentEffortChoices | null
    ): readonly AgentEffort[] {
        if (model === null || efforts === null) {
            return AGENT_EFFORTS;
        }
        return efforts.effortsByModel[model] ?? AGENT_EFFORTS;
    }

    public static toOffered(
        effort: AgentEffort | null,
        levels: readonly AgentEffort[]
    ): AgentEffort | null {
        return effort !== null && levels.includes(effort) ? effort : null;
    }

    private static toUnavailableHintKey(origin: AgentEffortOrigin): string {
        return origin === AgentEffortOrigin.Run
            ? 'AGENT_EFFORT.UNAVAILABLE_FROM_RUN'
            : 'AGENT_EFFORT.UNAVAILABLE_FROM_AGENT';
    }

    private static toOrigin(source: AgentEffortSource): AgentEffortOrigin {
        return source === AgentEffortSource.Agent
            ? AgentEffortOrigin.Agent
            : AgentEffortOrigin.Model;
    }
}
