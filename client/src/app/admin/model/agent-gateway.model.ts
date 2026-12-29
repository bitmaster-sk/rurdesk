import { AgentEffortChoices } from 'src/app/agent/model/agent-effort-choices.model';
import { AgentStageOptionsByStage } from 'src/app/agent/model/agent-stage-options.model';

export interface AgentGateway extends AgentEffortChoices {
    idGateway: number;
    idUserAgent: number;
    gatewayUrl: string;
    createdAt: string;
    models: string[];
    /** What the gateway reported; `modelOverride` is what an admin chose for the agent. */
    modelDefault: string | null;
    modelOverride: string | null;
    modelsReportedAt: string | null;
    maxTurnsLimit: number | null;
    stageDefaults: AgentStageOptionsByStage;
}

export interface CreateAgentGatewayRes extends AgentGateway {
    trackerToGatewayToken: string;
}

export interface CreateAgentGatewayReq {
    gatewayUrl: string;
    modelOverride?: string | null;
    stageDefaults?: AgentStageOptionsByStage;
}
