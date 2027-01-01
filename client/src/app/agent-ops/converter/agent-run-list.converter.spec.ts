import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { User } from 'src/app/auth/model/user.model';
import { Project } from 'src/app/project/model/project.model';
import { AgentRunListItem } from '../model/agent-run-list.model';
import { finishedRun, listedRun } from 'src/testing/agent-run-list.fixture';
import { AgentRunListConverter } from './agent-run-list.converter';

const USERS = [
    { idUser: 5, name: 'Coder', colorAvatarBg: '#112233', avatarInitials: 'CX' }
] as User[];
const PROJECTS = [{ idProject: 1, name: 'RuRdesk' }] as Project[];

const toRow = (run: AgentRunListItem) =>
    AgentRunListConverter.toRows([run], USERS, PROJECTS, new Date(2026, 11, 31, 12))[0];

describe('AgentRunListConverter', () => {
    it('shows a waiting run of a task', () => {
        expect(toRow(listedRun(1))).toMatchObject({
            idRun: 1,
            number: 101,
            title: 'Task 1',
            untitled: null,
            link: '/project/1/issue/101',
            project: 'RuRdesk',
            agent: 'Coder',
            avatarColor: '#112233',
            avatarInitials: 'CX',
            state: AgentState.Waiting,
            stateLabel: 'AGENT.WORK.REASON.APPROVAL',
            stage: 'AGENT.STAGE.DESIGN',
            elapsedMs: 60_000,
            cost: '$1.42',
            finished: null
        });
    });

    it.each<[string, string | null, AgentState, string | null]>([
        ['working', null, AgentState.Working, null],
        ['queued', null, AgentState.Queued, null],
        ['paused', null, AgentState.Paused, null],
        ['closed', null, AgentState.Idle, 'AGENT_OPS.RUNS.STATE.CLOSED'],
        ['waiting', 'answer', AgentState.Waiting, 'AGENT.WORK.REASON.ANSWER'],
        ['waiting', 'merge', AgentState.Waiting, 'AGENT.WORK.REASON.MERGE'],
        ['waiting', 'new', AgentState.Waiting, null],
        ['done', null, AgentState.Done, null],
        ['failed', null, AgentState.Failed, 'AGENT.WORK.REASON.FAILED'],
        ['failed', 'pr_closed', AgentState.Failed, 'AGENT.WORK.REASON.PR_CLOSED'],
        ['answered', null, AgentState.Done, 'AGENT_OPS.RUNS.STATE.ANSWERED'],
        ['cancelled', null, AgentState.Idle, 'AGENT_OPS.RUNS.STATE.CANCELLED'],
        ['new', null, AgentState.Idle, 'AGENT_OPS.RUNS.STATE.UNKNOWN']
    ])('shows the state %s with the reason %s', (state, waitReason, shown, stateLabel) => {
        expect(toRow(listedRun(1, { state, waitReason }))).toMatchObject({
            state: shown,
            stateLabel
        });
    });

    it('tells when a run finished, with the day unless it was today', () => {
        const today = new Date(2026, 11, 31, 9, 5).toISOString();
        const before = new Date(2026, 11, 30, 9, 5).toISOString();
        expect(toRow(finishedRun(1, today)).finished).toBe('09:05');
        expect(toRow(finishedRun(1, before)).finished).toBe('Dec 30, 09:05');
    });

    it('does not know the time of a run that has not worked nor a missing cost', () => {
        const row = toRow(listedRun(1, { elapsedMs: 0, costUsd: null, stage: '' }));
        expect(row).toMatchObject({ elapsedMs: null, cost: null, stage: '' });
        const running = toRow(listedRun(1, { elapsedMs: 0, runningSince: '2026-12-31T10:00:00Z' }));
        expect(running.elapsedMs).toBe(0);
    });

    it('marks an estimated cost and keeps an unknown stage', () => {
        const row = toRow(listedRun(1, { isCostEstimated: true, stage: 'other' }));
        expect(row).toMatchObject({ cost: '≈ $1.42', stage: 'other' });
    });

    it('names a conversation without a title and one that cannot be opened', () => {
        const chat = listedRun(1, {
            kind: 'chat',
            idProject: null,
            idIssuePublic: null,
            issueTitle: null,
            idConversation: 7
        });
        expect(toRow(chat)).toMatchObject({
            number: null,
            title: '',
            untitled: 'AGENT_CHAT.UNTITLED',
            link: '/agent-chat/7',
            project: null
        });
        expect(
            toRow({
                ...chat,
                kind: 'report',
                idProject: 1,
                idConversation: null,
                conversationTitle: 'Costs of June'
            })
        ).toMatchObject({ title: 'Costs of June', link: null });
    });

    it.each([
        ['chat', 'AGENT_OPS.RUNS.KIND.CHAT'],
        ['report', 'AGENT_OPS.RUNS.KIND.REPORT']
    ])('calls the only stage of a %s the same as the filter of kinds', (kind, stage) => {
        expect(toRow(listedRun(1, { kind, stage: kind }))).toMatchObject({ stage });
    });

    it('does not name an agent that is not among the users', () => {
        expect(toRow(listedRun(1, { idUserAgent: 6 }))).toMatchObject({
            idUserAgent: 6,
            agent: null
        });
    });
});
