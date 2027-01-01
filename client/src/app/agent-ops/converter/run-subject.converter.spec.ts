import { RunSubject } from '../entity/run-subject.entity';
import { RunSubjectConverter } from './run-subject.converter';

const NOTHING: RunSubject = {
    idProject: 1,
    idIssuePublic: null,
    issueTitle: null,
    idRelease: null,
    releaseName: null
};

describe('RunSubjectConverter', () => {
    it.each<[string, Partial<RunSubject>, string, string | null]>([
        ['a task', { idIssuePublic: 316, issueTitle: 'Runs' }, 'Runs', '/project/1/issue/316'],
        ['a release', { idRelease: 4, releaseName: '1.4' }, '1.4', '/project/1/release/4'],
        [
            'a conversation',
            { idConversation: 7, conversationTitle: 'Hello' },
            'Hello',
            '/agent-chat/7'
        ],
        [
            'a report',
            { idConversation: 7, conversationTitle: 'Hello', idReport: 9, reportName: 'Costs' },
            'Costs',
            '/project/1/report/9'
        ],
        ['a conversation that cannot be opened', { conversationTitle: 'Hello' }, 'Hello', null],
        ['nothing', {}, '', null]
    ])('names and links %s', (_, subject, title, link) => {
        const run = { ...NOTHING, ...subject };
        expect(RunSubjectConverter.toTitle(run)).toBe(title);
        expect(RunSubjectConverter.toLink(run)).toBe(link);
    });
});
