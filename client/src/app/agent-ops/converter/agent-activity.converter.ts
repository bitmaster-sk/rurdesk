import { format, isSameDay } from 'date-fns';
import { STAGE_LABELS } from 'src/app/agent/model/agent-stage.enum';
import { User } from 'src/app/auth/model/user.model';
import { Project } from 'src/app/project/model/project.model';
import { AgentActivityType } from '../constants/agent-activity-type.enum';
import { AgentActivityRow, AgentActivityTone } from '../entity/agent-activity-row.entity';
import { AgentActivityItem } from '../model/agent-activity.model';

type Translate = (key: string, params?: Record<string, string | number>) => string;

interface ActivityLook {
    icon: string;
    tone: AgentActivityTone;
    text: string;
    /** Translation key used instead of `text` when the stage is known. */
    textStage?: string;
}

const EVENT = 'AGENT_OPS.ACTIVITY.EVENT';

const OTHER: ActivityLook = { icon: 'point', tone: 'neutral', text: `${EVENT}.OTHER` };

const LOOKS: Record<AgentActivityType, ActivityLook> = {
    [AgentActivityType.Started]: {
        icon: 'player-play',
        tone: 'info',
        text: `${EVENT}.STARTED`,
        textStage: `${EVENT}.STARTED_STAGE`
    },
    [AgentActivityType.StageCompleted]: {
        icon: 'check',
        tone: 'info',
        text: `${EVENT}.STAGE_COMPLETED`,
        textStage: `${EVENT}.STAGE_COMPLETED_STAGE`
    },
    [AgentActivityType.WaitingAnswer]: {
        icon: 'message-question',
        tone: 'warning',
        text: `${EVENT}.WAITING_ANSWER`,
        textStage: `${EVENT}.WAITING_ANSWER_STAGE`
    },
    [AgentActivityType.WaitingApproval]: {
        icon: 'hourglass',
        tone: 'warning',
        text: `${EVENT}.WAITING_APPROVAL`,
        textStage: `${EVENT}.WAITING_APPROVAL_STAGE`
    },
    [AgentActivityType.Approved]: {
        icon: 'thumb-up',
        tone: 'success',
        text: `${EVENT}.APPROVED`,
        textStage: `${EVENT}.APPROVED_STAGE`
    },
    [AgentActivityType.FeedbackSent]: {
        icon: 'message',
        tone: 'neutral',
        text: `${EVENT}.FEEDBACK_SENT`
    },
    [AgentActivityType.Queued]: { icon: 'clock', tone: 'neutral', text: `${EVENT}.QUEUED` },
    [AgentActivityType.Resumed]: { icon: 'refresh', tone: 'info', text: `${EVENT}.RESUMED` },
    [AgentActivityType.PrReady]: {
        icon: 'git-pull-request',
        tone: 'warning',
        text: `${EVENT}.PR_READY`,
        textStage: `${EVENT}.PR_READY_STAGE`
    },
    [AgentActivityType.PrMerged]: {
        icon: 'git-merge',
        tone: 'success',
        text: `${EVENT}.PR_MERGED`
    },
    [AgentActivityType.PrClosed]: {
        icon: 'git-pull-request-closed',
        tone: 'danger',
        text: `${EVENT}.PR_CLOSED`
    },
    [AgentActivityType.Done]: { icon: 'circle-check', tone: 'success', text: `${EVENT}.DONE` },
    [AgentActivityType.Failed]: {
        icon: 'alert-triangle',
        tone: 'danger',
        text: `${EVENT}.FAILED`,
        textStage: `${EVENT}.FAILED_STAGE`
    },
    [AgentActivityType.Cancelled]: { icon: 'ban', tone: 'neutral', text: `${EVENT}.CANCELLED` },
    [AgentActivityType.Other]: OTHER
};

export abstract class AgentActivityConverter {
    public static toRows(
        items: AgentActivityItem[],
        users: User[],
        projects: Project[],
        translate: Translate,
        now: Date
    ): AgentActivityRow[] {
        const usersById = new Map(users.map(user => [user.idUser, user]));
        const projectNames = new Map(projects.map(project => [project.idProject, project.name]));
        return items.map(item => {
            const { icon, tone } = this.toLook(item);
            const agent = usersById.get(item.idUserAgent);
            const createdAt = new Date(item.createdAt);
            return {
                idEvent: item.idEvent,
                createdAt: item.createdAt,
                time: format(createdAt, isSameDay(createdAt, now) ? 'HH:mm' : 'MMM d, HH:mm'),
                icon,
                tone,
                agent:
                    agent?.name ?? translate('AGENT_OPS.UNKNOWN_AGENT', { id: item.idUserAgent }),
                avatarColor: agent?.colorAvatarBg ?? '',
                avatarInitials: agent?.avatarInitials ?? null,
                text: this.toText(item, usersById, translate),
                project: (item.idProject !== null && projectNames.get(item.idProject)) || null,
                number: item.idIssuePublic,
                title: item.issueTitle ?? item.releaseName ?? '',
                link: this.toLink(item)
            };
        });
    }

    private static toLook(item: AgentActivityItem): ActivityLook {
        return (LOOKS as Partial<Record<string, ActivityLook>>)[item.type] ?? OTHER;
    }

    private static toText(
        item: AgentActivityItem,
        usersById: Map<number, User>,
        translate: Translate
    ): string {
        const look = this.toLook(item);
        const event =
            item.stage !== null && look.textStage
                ? translate(look.textStage, { stage: this.toStage(item.stage, translate) })
                : translate(look.text);
        if (item.idUser === null) {
            return event;
        }
        const user =
            usersById.get(item.idUser)?.name ?? translate('AGENT_OPS.ACTIVITY.UNKNOWN_USER');
        return translate('AGENT_OPS.ACTIVITY.BY', { event, user });
    }

    private static toStage(stage: string, translate: Translate): string {
        const label = (STAGE_LABELS as Partial<Record<string, string>>)[stage];
        return label ? translate(label) : stage;
    }

    private static toLink(item: AgentActivityItem): string | null {
        if (item.idIssuePublic !== null) {
            return `/project/${item.idProject}/issue/${item.idIssuePublic}`;
        }
        return item.idRelease === null
            ? null
            : `/project/${item.idProject}/release/${item.idRelease}`;
    }
}
