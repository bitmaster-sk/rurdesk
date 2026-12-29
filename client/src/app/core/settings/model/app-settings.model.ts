import { AgentStage } from 'src/app/agent/model/agent-stage.enum';

export interface AppSettings {
    tablePageSize: number;
    kanbanPageSize: number;
    ganttBacklogPageSize: number;
    sprintVelocityLimit: number;
    userApiKeyLimit: number;
    isAgentThinkingPersisted: boolean;
    agentThinkingMaxKb: number;
    attachmentMaxSizeMb: number;
    agentStageDefaults: AppStageDefaults;
    wikiAlwaysTokenLimit: number;
    plantUmlServerUrl: string;
}

/** The turn limits of the agents that have none of their own. */
export type AppStageDefaults = Partial<Record<AgentStage, { maxTurns: number }>>;

export type UpdateAppSettingsReq = Partial<AppSettings>;
