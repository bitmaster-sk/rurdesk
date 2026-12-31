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
    idRelease: null,
    releaseName: null,
    idConversation: null,
    conversationTitle: null,
    idReport: null,
    reportName: null,
    stage: 'design',
    elapsedMs: 60_000,
    runningSince: null,
    isStale: false,
    waitReason: null
};

const OTHER_ISSUE: AgentFleetWork = {
    ...ISSUE,
    idProject: 2,
    idIssuePublic: 41,
    issueTitle: 'Export invoices',
    stage: 'implementation'
};

const RELEASE: AgentFleetWork = {
    ...ISSUE,
    idProject: 2,
    idIssuePublic: null,
    issueTitle: null,
    idRelease: 14,
    releaseName: '1.4.0',
    stage: 'release_notes'
};

const CHAT: AgentFleetWork = {
    ...ISSUE,
    idIssuePublic: null,
    issueTitle: null,
    idConversation: 12,
    conversationTitle: 'How does the login work?',
    stage: 'chat'
};

const QUESTION: AgentFleetWork = { ...ISSUE, waitReason: 'answer' };
const MERGE: AgentFleetWork = { ...ISSUE, idIssuePublic: 7, waitReason: 'merge' };

function fleetRow(row: Partial<AgentFleetItem>): AgentFleetItem {
    return {
        idUserAgent: 5,
        state: 'idle',
        offlineSince: null,
        isBusy: false,
        queueCount: 0,
        waiting: [],
        failed: [],
        working: null,
        isHiddenWaiting: false,
        isHiddenFailed: false,
        ...row
    };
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
                fleetRow({ idUserAgent: 6, state: 'queued', queueCount: 1 }),
                fleetRow({ idUserAgent: 5, state: 'working', isBusy: true }),
                fleetRow({ idUserAgent: 4, state: 'waiting', waiting: [QUESTION] }),
                fleetRow({ idUserAgent: 3, state: 'failed', failed: [ISSUE] })
            ],
            USERS,
            PROJECTS
        );

        expect(rows.map(row => row.idUserAgent)).toEqual([3, 4, 5, 6, 7, 8]);
        expect(rows.map(row => row.state)).toEqual([
            AgentState.Failed,
            AgentState.Waiting,
            AgentState.Working,
            AgentState.Queued,
            AgentState.Idle,
            AgentState.Idle
        ]);
    });

    it('orders an agent that needs others among those that need the user', () => {
        const order = (state: string) =>
            AgentRosterConverter.toRows(
                [
                    fleetRow({ idUserAgent: 5, state: 'waiting' }),
                    fleetRow({ idUserAgent: 6, state }),
                    fleetRow({ idUserAgent: 7, state: 'working', isBusy: true })
                ],
                USERS,
                PROJECTS
            ).map(row => row.idUserAgent);

        expect(order('waiting')).toEqual([6, 5, 7]);
        expect(order('waiting_others')).toEqual([6, 5, 7]);
    });

    it('puts an offline agent first and keeps its work', () => {
        const offlineSince = '2026-12-29T09:12:00Z';
        const [first, second] = AgentRosterConverter.toRows(
            [
                fleetRow({ idUserAgent: 6, state: 'failed', failed: [ISSUE] }),
                fleetRow({
                    idUserAgent: 5,
                    state: 'offline',
                    offlineSince,
                    isBusy: true,
                    failed: [ISSUE],
                    waiting: [QUESTION, MERGE],
                    working: OTHER_ISSUE
                })
            ],
            USERS,
            PROJECTS
        );

        expect(first).toMatchObject({ idUserAgent: 5, state: AgentState.Offline, offlineSince });
        expect(first.exceptions.map(work => work.state)).toEqual([
            AgentState.Failed,
            AgentState.Waiting,
            null
        ]);
        expect(first.working?.number).toBe(41);
        expect(second.offlineSince).toBeNull();
    });

    it('takes the avatar of the agent from the users', () => {
        const row = toRow({});

        expect(row.avatarColor).toBe('#112233');
        expect(row.avatarInitials).toBe('CX');
    });

    it('shows the task that waits with its project, link, state and reason', () => {
        const row = toRow({ state: 'waiting', waiting: [QUESTION] });

        expect(row.exceptions).toEqual([
            {
                number: 319,
                title: 'Agents roster',
                untitled: null,
                link: '/project/1/issue/319',
                project: 'RuRdesk',
                state: AgentState.Waiting,
                stages: [],
                stage: 'design',
                elapsedMs: 60_000,
                runningSince: null,
                isStale: false,
                reason: 'AGENT.WORK.REASON.ANSWER',
                hint: 'AGENT.WORK.HINT.ANSWER',
                agent: 'Coder'
            }
        ]);
        expect(row.working).toBeNull();
    });

    it.each([
        ['answer', 'ANSWER'],
        ['approval', 'APPROVAL'],
        ['merge', 'MERGE'],
        ['pr_closed', 'PR_CLOSED']
    ])('tells why the work waits and what to do: %s', (waitReason, key) => {
        const row = toRow({ state: 'waiting', waiting: [{ ...ISSUE, waitReason }] });

        expect(row.exceptions[0]).toMatchObject({
            reason: `AGENT.WORK.REASON.${key}`,
            hint: `AGENT.WORK.HINT.${key}`
        });
    });

    it('gives no reason it does not know', () => {
        const row = toRow({ state: 'waiting', waiting: [{ ...ISSUE, waitReason: 'budget' }] });

        expect(row.exceptions[0]).toMatchObject({ number: 319, reason: null, hint: null });
    });

    it('tells what to do about a failed task and failed release notes', () => {
        const row = toRow({ state: 'failed', failed: [ISSUE, RELEASE] });

        expect(row.exceptions).toMatchObject([
            {
                state: AgentState.Failed,
                reason: 'AGENT.WORK.REASON.FAILED',
                hint: 'AGENT.WORK.HINT.FAILED'
            },
            {
                state: AgentState.Failed,
                reason: 'AGENT.WORK.REASON.FAILED',
                hint: 'AGENT.WORK.HINT.FAILED_RELEASE'
            }
        ]);
    });

    it('lists failed tasks before the waiting ones and keeps their order', () => {
        const row = toRow({
            state: 'failed',
            failed: [OTHER_ISSUE, { ...ISSUE, idIssuePublic: 8 }],
            waiting: [QUESTION, MERGE]
        });

        expect(row.exceptions.map(work => work.number)).toEqual([41, 8, 319, 7]);
        expect(row.mainExceptions.map(work => [work.number, work.state])).toEqual([
            [41, AgentState.Failed],
            [319, AgentState.Waiting]
        ]);
    });

    it('calls an open pull request a need for a person only when the agent needs one', () => {
        const stateOf = (item: Partial<AgentFleetItem>) =>
            toRow({ waiting: [MERGE], ...item }).exceptions.at(-1)?.state;

        expect(stateOf({ state: 'waiting' })).toBe(AgentState.Waiting);
        expect(stateOf({ state: 'failed', failed: [ISSUE] })).toBeNull();
        expect(stateOf({ state: 'working', isBusy: true, working: ISSUE })).toBeNull();
        expect(stateOf({ state: 'queued', queueCount: 1 })).toBeNull();
    });

    it.each([
        ['waiting', { waiting: [QUESTION] }],
        ['failed', { failed: [ISSUE] }]
    ])('marks the running task of an agent that is %s', (state, item) => {
        const row = toRow({ state, isBusy: true, working: OTHER_ISSUE, ...item });

        expect(row.working).toMatchObject({
            number: 41,
            title: 'Export invoices',
            link: '/project/2/issue/41',
            project: 'Web shop',
            state: AgentState.Working
        });
    });

    it('marks the running task also when the agent only works', () => {
        const row = toRow({ state: 'working', isBusy: true, working: ISSUE });

        expect(row.exceptions).toEqual([]);
        expect(row.working).toMatchObject({
            number: 319,
            state: AgentState.Working,
            reason: null,
            hint: null
        });
    });

    it('passes the time, the silence of the work and the queue on', () => {
        const runningSince = '2026-12-28T10:00:00Z';
        const row = toRow({
            state: 'working',
            isBusy: true,
            queueCount: 3,
            working: { ...ISSUE, runningSince, isStale: true }
        });

        expect(row.working).toMatchObject({ elapsedMs: 60_000, runningSince, isStale: true });
        expect(row.queueCount).toBe(3);
        expect(row.isBusy).toBe(true);
    });

    it.each(['working', 'waiting', 'failed'])(
        'tells about running work it may not show of an agent that is %s',
        state => {
            const row = toRow({ state, isBusy: true });

            expect(row.working).toMatchObject({
                isPrivate: true,
                state: AgentState.Working,
                title: '',
                link: null,
                reason: null
            });
        }
    );

    it('tells about failed and waiting work it may not show after what it shows', () => {
        const row = toRow({
            state: 'failed',
            failed: [ISSUE],
            waiting: [QUESTION],
            isHiddenFailed: true,
            isHiddenWaiting: true
        });

        expect(row.exceptions.map(work => [work.isPrivate ?? false, work.state])).toEqual([
            [false, AgentState.Failed],
            [true, AgentState.Failed],
            [false, AgentState.Waiting],
            [true, AgentState.WaitingOthers]
        ]);
        expect(row.mainExceptions.map(work => work.number)).toEqual([319, 319]);
        expect(row.working).toBeNull();
    });

    it('has only the private work of an agent that needs somebody else', () => {
        const row = toRow({ state: 'waiting_others', isHiddenWaiting: true });

        expect(row.state).toBe(AgentState.WaitingOthers);
        expect(row.mainExceptions).toMatchObject([
            { isPrivate: true, state: AgentState.WaitingOthers }
        ]);
        expect(row.exceptions).toHaveLength(1);
    });

    it('names and links the release instead of a task', () => {
        const row = toRow({ state: 'working', isBusy: true, working: RELEASE });

        expect(row.working).toMatchObject({
            number: null,
            title: '1.4.0',
            link: '/project/2/release/14',
            project: 'Web shop'
        });
    });

    it('names and links a chat of the user', () => {
        const row = toRow({ state: 'working', isBusy: true, working: CHAT });

        expect(row.working).toMatchObject({
            number: null,
            title: 'How does the login work?',
            link: '/agent-chat/12',
            project: 'RuRdesk',
            stage: 'chat'
        });
    });

    it('names and links a report the agent builds for the user', () => {
        const working = { ...CHAT, idReport: 5, reportName: 'Weekly', stage: 'report' };
        const row = toRow({ state: 'working', isBusy: true, working });

        expect(row.working).toMatchObject({
            title: 'Weekly',
            link: '/project/1/report/5',
            project: 'RuRdesk',
            stage: 'report'
        });
    });

    it('has a stand-in for the name of a new chat and no project for a global one', () => {
        const working = { ...CHAT, idProject: null, conversationTitle: '' };
        const row = toRow({ state: 'working', isBusy: true, working });

        expect(row.working).toMatchObject({
            title: '',
            untitled: 'AGENT_CHAT.UNTITLED',
            link: '/agent-chat/12',
            project: null
        });
    });

    it('takes a state it does not know for idle', () => {
        expect(toRow({ state: 'paused' }).state).toBe(AgentState.Idle);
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
