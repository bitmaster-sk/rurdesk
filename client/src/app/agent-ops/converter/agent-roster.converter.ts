import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { AgentWorkView } from 'src/app/agent/entity/agent-work.entity';
import { User } from 'src/app/auth/model/user.model';
import { Project } from 'src/app/project/model/project.model';
import { AgentRosterRow } from '../entity/agent-roster-row.entity';
import { AgentFleetItem, AgentFleetWork } from '../model/agent-fleet.model';

/** The states of the roster in the order of its rows. */
const STATE_ORDER = [AgentState.Waiting, AgentState.Working, AgentState.Idle];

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
        const isWaiting = state === AgentState.Waiting;
        const isHidden = row.isBusy && !row.working;
        return {
            idUserAgent: row.idUserAgent,
            name: user?.name ?? null,
            avatarColor: user?.colorAvatarBg ?? '',
            avatarInitials: user?.avatarInitials ?? null,
            state,
            stateLabel: state === AgentState.Working && isHidden ? 'AGENT_OPS.BUSY' : null,
            waiting: row.waiting.map(work => this.toWork(work, AgentState.Waiting, projectNames)),
            working:
                row.working &&
                this.toWork(row.working, isWaiting ? AgentState.Working : null, projectNames),
            isHiddenWork: isWaiting && isHidden
        };
    }

    private static toWork(
        work: AgentFleetWork,
        state: AgentState | null,
        projectNames: Map<number, string>
    ): AgentWorkView {
        return {
            number: work.idIssuePublic,
            title: work.issueTitle ?? work.releaseName ?? '',
            link:
                work.idIssuePublic === null
                    ? null
                    : `/project/${work.idProject}/issue/${work.idIssuePublic}`,
            project: projectNames.get(work.idProject) ?? null,
            state,
            stages: [],
            stage: work.stage,
            elapsedMs: null,
            runningSince: null,
            reason: null
        };
    }

    /** Agents without a name go last within their state. */
    private static compare(a: AgentRosterRow, b: AgentRosterRow): number {
        const byState = STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state);
        if (byState !== 0) {
            return byState;
        }
        if (a.name === null || b.name === null) {
            return Number(a.name === null) - Number(b.name === null);
        }
        return a.name.localeCompare(b.name);
    }
}
