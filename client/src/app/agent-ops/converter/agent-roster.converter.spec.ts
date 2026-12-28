import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { User } from 'src/app/auth/model/user.model';
import { Project } from 'src/app/project/model/project.model';
import { AgentFleetItem, AgentFleetWork } from '../model/agent-fleet.model';
import { AgentRosterConverter } from './agent-roster.converter';

const USERS = [
    { idUser: 5, name: 'Coder', colorAvatarBg: '#112233', avatarInitials: 'CX' },
    { idUser: 6, name: 'Builder' },
    { idUser: 7, name: 'Ada' },
    { idUser: 8, name: 'Tester' }
] as User[];

const PROJECTS = [
    { idProject: 1, name: 'RuRdesk' },
    { idProject: 2, name: 'Web shop' }
] as Project[];

const ISSUE: AgentFleetWork = {
    idProject: 1,
    idIssuePublic: 319,
    issueTitle: 'Agents roster',
    releaseName: null,
    stage: 'design'
};

const OTHER_ISSUE: AgentFleetWork = {
    idProject: 2,
    idIssuePublic: 41,
    issueTitle: 'Export invoices',
    releaseName: null,
    stage: 'implementation'
};

const RELEASE: AgentFleetWork = {
    idProject: 2,
    idIssuePublic: null,
    issueTitle: null,
    releaseName: '1.4.0',
    stage: 'release_notes'
};

function fleetRow(row: Partial<AgentFleetItem>): AgentFleetItem {
    return { idUserAgent: 5, state: 'idle', isBusy: false, waiting: [], working: null, ...row };
}

function toRow(row: Partial<AgentFleetItem>) {
    return AgentRosterConverter.toRows([fleetRow(row)], USERS, PROJECTS)[0];
}

describe('AgentRosterConverter', () => {
    it('orders agents by state and then by name', () => {
        const rows = AgentRosterConverter.toRows(
            [
                fleetRow({ idUserAgent: 8 }),
                fleetRow({ idUserAgent: 7 }),
                fleetRow({ idUserAgent: 6, state: 'working', isBusy: true }),
                fleetRow({ idUserAgent: 5, state: 'waiting', waiting: [ISSUE] })
            ],
            USERS,
            PROJECTS
        );

        expect(rows.map(row => row.name)).toEqual(['Coder', 'Builder', 'Ada', 'Tester']);
        expect(rows.map(row => row.state)).toEqual([
            AgentState.Waiting,
            AgentState.Working,
            AgentState.Idle,
            AgentState.Idle
        ]);
    });

    it('takes the avatar of the agent from the users', () => {
        const row = toRow({});

        expect(row.avatarColor).toBe('#112233');
        expect(row.avatarInitials).toBe('CX');
    });

    it('shows the task that waits with its project, link and state', () => {
        const row = toRow({ state: 'waiting', waiting: [ISSUE] });

        expect(row.waiting).toEqual([
            {
                number: 319,
                title: 'Agents roster',
                link: '/project/1/issue/319',
                project: 'RuRdesk',
                state: AgentState.Waiting,
                stages: [],
                stage: 'design',
                elapsedMs: null,
                runningSince: null,
                reason: null
            }
        ]);
        expect(row.working).toBeNull();
        expect(row.isHiddenWork).toBe(false);
    });

    it('keeps the order of the waiting tasks', () => {
        const third = { ...ISSUE, idIssuePublic: 7 };
        const row = toRow({ state: 'waiting', waiting: [OTHER_ISSUE, ISSUE, third] });

        expect(row.waiting.map(work => work.number)).toEqual([41, 319, 7]);
    });

    it('shows the running task of an agent that also waits', () => {
        const row = toRow({
            state: 'waiting',
            isBusy: true,
            waiting: [ISSUE],
            working: OTHER_ISSUE
        });

        expect(row.working).toMatchObject({
            number: 41,
            title: 'Export invoices',
            link: '/project/2/issue/41',
            project: 'Web shop',
            state: AgentState.Working
        });
        expect(row.isHiddenWork).toBe(false);
    });

    it('shows release notes written by an agent that also waits', () => {
        const row = toRow({ state: 'waiting', isBusy: true, waiting: [ISSUE], working: RELEASE });

        expect(row.working).toMatchObject({
            number: null,
            title: '1.4.0',
            link: null,
            project: 'Web shop',
            state: AgentState.Working
        });
    });

    it('tells that an agent that waits also does work it may not show', () => {
        const row = toRow({ state: 'waiting', isBusy: true, waiting: [ISSUE] });

        expect(row.isHiddenWork).toBe(true);
        expect(row.working).toBeNull();
    });

    it('leaves the state of the work to the agent when nothing waits', () => {
        const row = toRow({ state: 'working', isBusy: true, working: ISSUE });

        expect(row.state).toBe(AgentState.Working);
        expect(row.stateLabel).toBeNull();
        expect(row.waiting).toEqual([]);
        expect(row.working).toMatchObject({ number: 319, state: null });
    });

    it('calls an agent with hidden work busy', () => {
        const row = toRow({ state: 'working', isBusy: true });

        expect(row.state).toBe(AgentState.Working);
        expect(row.stateLabel).toBe('AGENT_OPS.BUSY');
        expect(row.working).toBeNull();
        expect(row.isHiddenWork).toBe(false);
    });

    it('names the release instead of a task', () => {
        const row = toRow({ state: 'working', isBusy: true, working: RELEASE });

        expect(row.working).toMatchObject({ number: null, title: '1.4.0', link: null });
    });

    it('takes a state it does not know for idle', () => {
        expect(toRow({ state: 'queued' }).state).toBe(AgentState.Idle);
    });

    it('has no name for an agent that is not among the users', () => {
        const rows = AgentRosterConverter.toRows(
            [fleetRow({ idUserAgent: 99 }), fleetRow({ idUserAgent: 8 })],
            USERS,
            PROJECTS
        );

        expect(rows.map(row => row.name)).toEqual(['Tester', null]);
        expect(rows[1].idUserAgent).toBe(99);
    });

    it('leaves out a project it does not know', () => {
        const [row] = AgentRosterConverter.toRows(
            [fleetRow({ state: 'working', isBusy: true, working: ISSUE })],
            USERS,
            []
        );

        expect(row.working).toMatchObject({ number: 319, project: null });
    });
});
