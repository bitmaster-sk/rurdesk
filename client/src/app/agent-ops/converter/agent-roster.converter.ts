import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { AgentWorkView } from 'src/app/agent/entity/agent-work.entity';
import { User } from 'src/app/auth/model/user.model';
import { Project } from 'src/app/project/model/project.model';
import { AgentRosterRow } from '../entity/agent-roster-row.entity';
import { AgentFleetItem, AgentFleetWork } from '../model/agent-fleet.model';

/** The states of the roster in the order of its rows. */
export const STATE_ORDER = [
    AgentState.Offline,
    AgentState.Failed,
    AgentState.Waiting,
    AgentState.WaitingOthers,
    AgentState.Working,
    AgentState.Queued,
    AgentState.Idle
];

/** Translation keys of a reason and of what a person should do about it. */
type WorkReason = Pick<AgentWorkView, 'reason' | 'hint'>;

const MERGE = 'merge';

const WAIT_REASONS = new Map<string | null, WorkReason>([
    ['answer', { reason: 'AGENT.WORK.REASON.ANSWER', hint: 'AGENT.WORK.HINT.ANSWER' }],
    ['approval', { reason: 'AGENT.WORK.REASON.APPROVAL', hint: 'AGENT.WORK.HINT.APPROVAL' }],
    [MERGE, { reason: 'AGENT.WORK.REASON.MERGE', hint: 'AGENT.WORK.HINT.MERGE' }],
    ['pr_closed', { reason: 'AGENT.WORK.REASON.PR_CLOSED', hint: 'AGENT.WORK.HINT.PR_CLOSED' }]
]);

const NO_REASON: WorkReason = { reason: null, hint: null };

const PRIVATE_WORK: AgentWorkView = {
    reason: null,
    isPrivate: true,
    number: null,
    title: '',
    link: null,
    stages: [],
    stage: '',
    elapsedMs: null,
    runningSince: null
};

export abstract class AgentRosterConverter {
    public static toRows(
        fleet: AgentFleetItem[],
        users: User[],
        projects: Project[]
    ): AgentRosterRow[] {
        const usersById = new Map(users.map(user => [user.idUser, user]));
        const projectNames = new Map(projects.map(project => [project.idProject, project.name]));
        return fleet
            .map(row => this.toRow(row, usersById.get(row.idUserAgent), projectNames))
            .sort((a, b) => this.compare(a, b));
    }

    private static toRow(
        row: AgentFleetItem,
        user: User | undefined,
        projectNames: Map<number, string>
    ): AgentRosterRow {
        const state = STATE_ORDER.find((known: string) => known === row.state) ?? AgentState.Idle;
        const name = user?.name ?? null;
        const toView = (
            work: AgentFleetWork,
            workState: AgentState | null,
            reason: WorkReason
        ): AgentWorkView => ({
            ...this.toWork(work, projectNames),
            ...reason,
            state: workState,
            agent: name
        });
        const failed = row.failed.map(work =>
            toView(work, AgentState.Failed, {
                reason: 'AGENT.WORK.REASON.FAILED',
                hint:
                    work.idRelease === null
                        ? 'AGENT.WORK.HINT.FAILED'
                        : 'AGENT.WORK.HINT.FAILED_RELEASE'
            })
        );
        // An open pull request alone does not make a busy agent need a person.
        const waiting = row.waiting.map(work =>
            toView(
                work,
                work.waitReason !== MERGE || state === AgentState.Waiting
                    ? AgentState.Waiting
                    : null,
                WAIT_REASONS.get(work.waitReason) ?? NO_REASON
            )
        );
        const running = row.working
            ? toView(row.working, AgentState.Working, NO_REASON)
            : { ...PRIVATE_WORK, state: AgentState.Working };
        if (row.isHiddenFailed) {
            failed.push({ ...PRIVATE_WORK, state: AgentState.Failed });
        }
        if (row.isHiddenWaiting) {
            waiting.push({ ...PRIVATE_WORK, state: AgentState.WaitingOthers });
        }
        return {
            idUserAgent: row.idUserAgent,
            name,
            avatarColor: user?.colorAvatarBg ?? '',
            avatarInitials: user?.avatarInitials ?? null,
            state,
            offlineSince: row.offlineSince,
            isBusy: row.isBusy,
            queueCount: row.queueCount,
            exceptions: [...failed, ...waiting],
            mainExceptions: [...failed.slice(0, 1), ...waiting.slice(0, 1)],
            working: row.isBusy ? running : null
        };
    }

    private static toWork(
        work: AgentFleetWork,
        projectNames: Map<number, string>
    ): Omit<AgentWorkView, 'reason'> {
        return {
            number: work.idIssuePublic,
            title:
                work.issueTitle ??
                work.releaseName ??
                work.reportName ??
                work.conversationTitle ??
                '',
            untitled: work.idConversation === null ? null : 'AGENT_CHAT.UNTITLED',
            link: this.toLink(work),
            project: (work.idProject !== null && projectNames.get(work.idProject)) || null,
            stages: [],
            stage: work.stage,
            elapsedMs: work.elapsedMs,
            runningSince: work.runningSince,
            isStale: work.isStale
        };
    }

    private static toLink(work: AgentFleetWork): string | null {
        if (work.idIssuePublic !== null) {
            return `/project/${work.idProject}/issue/${work.idIssuePublic}`;
        }
        if (work.idReport !== null) {
            return `/project/${work.idProject}/report/${work.idReport}`;
        }
        if (work.idConversation !== null) {
            return `/agent-chat/${work.idConversation}`;
        }
        return work.idRelease === null
            ? null
            : `/project/${work.idProject}/release/${work.idRelease}`;
    }

    /** Whom the agent waits for makes no difference, so everybody has the same order. */
    private static rank(state: AgentState): number {
        return STATE_ORDER.indexOf(state === AgentState.WaitingOthers ? AgentState.Waiting : state);
    }

    /** Agents without a name go last within their state. */
    private static compare(a: AgentRosterRow, b: AgentRosterRow): number {
        const byState = this.rank(a.state) - this.rank(b.state);
        if (byState !== 0) {
            return byState;
        }
        if (a.name === null || b.name === null) {
            return Number(a.name === null) - Number(b.name === null);
        }
        return a.name.localeCompare(b.name);
    }
}
