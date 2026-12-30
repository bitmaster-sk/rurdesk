export type AgentActivityTone = 'neutral' | 'info' | 'warning' | 'success' | 'danger';

export interface AgentActivityRow {
    idEvent: number;
    createdAt: string;
    time: string;
    icon: string;
    tone: AgentActivityTone;
    agent: string;
    avatarColor: string;
    avatarInitials: string | null;
    /** What happened, with the name of who stepped in. */
    text: string;
    project: string | null;
    number: number | null;
    title: string;
    link: string | null;
}
