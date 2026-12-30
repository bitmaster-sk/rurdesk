import en from 'src/assets/i18n/en.json';
import { User } from 'src/app/auth/model/user.model';
import { Project } from 'src/app/project/model/project.model';
import { AgentActivityItem } from '../model/agent-activity.model';
import { AgentActivityConverter } from './agent-activity.converter';

const NOW = new Date(2026, 11, 30, 15, 0);
const USERS = [
    { idUser: 5, name: 'Coder', colorAvatarBg: '#112233', avatarInitials: 'CX' },
    { idUser: 9, name: 'Anna' }
] as User[];
const PROJECTS = [{ idProject: 1, name: 'RuRdesk' }] as Project[];

function translate(key: string, params: Record<string, string | number> = {}): string {
    const text = key
        .split('.')
        .reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en);
    expect(text, key).toBeTypeOf('string');
    return (text as string).replace(/{{(\w+)}}/g, (_, name: string) => String(params[name]));
}

function toRow(values: Partial<AgentActivityItem> = {}) {
    const item: AgentActivityItem = {
        idEvent: 1,
        createdAt: new Date(2026, 11, 30, 9, 5).toISOString(),
        type: 'started',
        stage: 'design',
        idUserAgent: 5,
        idUser: null,
        idProject: 1,
        idIssuePublic: 314,
        issueTitle: 'Activity',
        idRelease: null,
        releaseName: null,
        ...values
    };
    return AgentActivityConverter.toRows([item], USERS, PROJECTS, translate, NOW)[0];
}

describe('AgentActivityConverter', () => {
    it.each([
        ['started', 'player-play', 'info', 'Started Design', 'Started working'],
        ['stage_completed', 'check', 'info', 'Finished Design', 'Finished a stage'],
        [
            'waiting_answer',
            'message-question',
            'warning',
            'Finished Design, waiting for an answer',
            'Waiting for an answer'
        ],
        [
            'waiting_approval',
            'hourglass',
            'warning',
            'Finished Design, waiting for approval',
            'Waiting for approval'
        ],
        ['approved', 'thumb-up', 'success', 'Design approved', 'Approved'],
        ['feedback_sent', 'message', 'neutral', 'Feedback sent', 'Feedback sent'],
        ['queued', 'clock', 'neutral', 'Queued', 'Queued'],
        ['resumed', 'refresh', 'info', 'Resumed', 'Resumed'],
        [
            'pr_ready',
            'git-pull-request',
            'warning',
            'Finished Design, pull request ready',
            'Pull request ready'
        ],
        ['pr_merged', 'git-merge', 'success', 'Pull request merged', 'Pull request merged'],
        [
            'pr_closed',
            'git-pull-request-closed',
            'danger',
            'Pull request closed without merge',
            'Pull request closed without merge'
        ],
        ['done', 'circle-check', 'success', 'Completed', 'Completed'],
        ['failed', 'alert-triangle', 'danger', 'Run failed in Design', 'Run failed'],
        ['cancelled', 'ban', 'neutral', 'Run cancelled', 'Run cancelled'],
        ['other', 'point', 'neutral', 'Run changed', 'Run changed'],
        ['from_the_future', 'point', 'neutral', 'Run changed', 'Run changed']
    ])('describes %s with and without a stage', (type, icon, tone, withStage, withoutStage) => {
        expect(toRow({ type })).toMatchObject({ icon, tone, text: withStage });
        expect(toRow({ type, stage: null })).toMatchObject({ icon, tone, text: withoutStage });
    });

    it('names who stepped in', () => {
        expect(toRow({ type: 'approved', idUser: 9 }).text).toBe('Design approved by Anna');
        expect(toRow({ type: 'cancelled', idUser: 404 }).text).toBe(
            'Run cancelled by Unknown user'
        );
    });

    it('shows a stage it does not know as it is', () => {
        expect(toRow({ stage: 'deployment' }).text).toBe('Started deployment');
    });

    it('calls an agent it does not know by its number', () => {
        expect(toRow().agent).toBe('Coder');
        expect(toRow({ idUserAgent: 6 }).agent).toBe('Agent 6');
    });

    it('has the avatar of the agent, not of who stepped in', () => {
        expect(toRow({ type: 'approved', idUser: 9 })).toMatchObject({
            avatarColor: '#112233',
            avatarInitials: 'CX'
        });
        expect(toRow({ idUserAgent: 6 })).toMatchObject({ avatarColor: '', avatarInitials: null });
    });

    it('links the task and the release', () => {
        expect(toRow()).toMatchObject({
            project: 'RuRdesk',
            number: 314,
            title: 'Activity',
            link: '/project/1/issue/314'
        });
        expect(
            toRow({
                idProject: 2,
                idIssuePublic: null,
                issueTitle: null,
                idRelease: 7,
                releaseName: 'v1.2'
            })
        ).toMatchObject({
            project: null,
            number: null,
            title: 'v1.2',
            link: '/project/2/release/7'
        });
        expect(toRow({ idIssuePublic: null, issueTitle: null })).toMatchObject({
            number: null,
            title: '',
            link: null
        });
    });

    it('shows the time today and adds the date to an older event', () => {
        expect(toRow().time).toBe('09:05');
        expect(toRow({ createdAt: new Date(2026, 11, 29, 9, 5).toISOString() }).time).toBe(
            'Dec 29, 09:05'
        );
    });
});
