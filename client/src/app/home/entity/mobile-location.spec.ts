import { describe, expect, it } from 'vitest';
import { IssueViewMode } from 'src/app/issue/constants/issue-view-modes.enum';
import { MobileTab } from '../constants/mobile-tab.enum';
import { MobileLocation } from './mobile-location';

describe('MobileLocation', () => {
    it.each([
        ['/project/1/issue/view/table', MobileTab.Tasks, 'HOME.TABLE'],
        ['/project/1/issue/view/kanban', MobileTab.Tasks, 'HOME.BOARD'],
        ['/project/1/issue/view/calendar?x=1', MobileTab.Tasks, 'HOME.CALENDAR'],
        ['/project/1/issue/view/gantt#a', MobileTab.Tasks, 'HOME.GANTT'],
        ['/project/1/issue/0', MobileTab.Tasks, 'HOME.TASKS'],
        ['/project/1/wiki', MobileTab.Wiki, 'HOME.WIKI'],
        ['/project/1/wiki/project/intro', MobileTab.Wiki, 'HOME.WIKI'],
        ['/message/list', MobileTab.Messages, 'HOME.MESSAGES'],
        ['/message', MobileTab.Messages, 'HOME.MESSAGES'],
        ['/agent-chat', MobileTab.AgentChat, 'AGENT_CHAT.MENU_LABEL'],
        ['/agent-chat?idProject=3', MobileTab.AgentChat, 'AGENT_CHAT.MENU_LABEL'],
        ['/agents', MobileTab.More, 'AGENT_OPS.MENU_LABEL'],
        ['/agents/runs?view=finished', MobileTab.More, 'AGENT_OPS.RUNS.TITLE'],
        ['/project/1/view', MobileTab.More, 'HOME.OVERVIEW'],
        ['/project/1/release/4', MobileTab.More, 'HOME.RELEASES'],
        ['/project/1/report', MobileTab.More, 'HOME.REPORTS'],
        ['/project/1/report/5?filters=%7B%7D', MobileTab.More, 'HOME.REPORTS'],
        ['/project/1/settings', MobileTab.More, 'PROJECT.SETTINGS'],
        ['/project/1/settings/tags', MobileTab.More, 'PROJECT.SETTINGS'],
        ['/admin/users', MobileTab.More, 'ADMIN.USERS'],
        ['/admin/skills', MobileTab.More, 'SKILL.TITLE'],
        ['/admin/settings/general', MobileTab.More, 'ADMIN.SETTINGS'],
        ['/user', MobileTab.More, 'USER.MY_PAGE'],
        ['/user/settings', MobileTab.More, 'USER.SETTINGS'],
        ['/', MobileTab.More, 'HOME.OVERVIEW']
    ])('puts %s on its tab with its menu item as the title', (url, tab, titleKey) => {
        const location = MobileLocation.of(url);

        expect(location.tab).toBe(tab);
        expect(location.titleKey).toBe(titleKey);
        expect(location.isConversation).toBe(false);
        expect(location.hasOwnHeader).toBe(false);
    });

    it.each([
        ['/message/3/1/view', MobileTab.Messages],
        ['/agent-chat/7', MobileTab.AgentChat],
        ['/agent-chat/7?idProject=1', MobileTab.AgentChat],
        ['/agent-chat?new=1', MobileTab.AgentChat],
        ['/agent-chat?idProject=2&new=1', MobileTab.AgentChat]
    ])('takes %s for an open conversation', (url, tab) => {
        expect(MobileLocation.of(url)).toMatchObject({ tab, isConversation: true });
    });

    it.each([
        ['/message/3/1/view', true],
        ['/agent-chat/7', true],
        ['/agent-chat/7?idProject=1', true],
        ['/agent-chat?new=1', false]
    ])('tells whether %s brings the only header of the screen', (url, hasOwnHeader) => {
        expect(MobileLocation.of(url).hasOwnHeader).toBe(hasOwnHeader);
    });

    it.each(['/project/1/issue/12', '/project/1/issue/12?x=1', '/project/1/issue/12#c5'])(
        'takes the open task %s for a conversation with its own header',
        url => {
            expect(MobileLocation.of(url)).toMatchObject({
                tab: MobileTab.Tasks,
                titleKey: 'HOME.TASKS',
                hasOwnHeader: true,
                isConversation: true
            });
        }
    );

    it.each(['/project/1/issue/0', '/project/1/issue/view/table'])(
        'leaves %s under the top bar of the shell',
        url => {
            expect(MobileLocation.of(url)).toMatchObject({
                hasOwnHeader: false,
                isConversation: false
            });
        }
    );

    it('knows the open view of the tasks', () => {
        expect(MobileLocation.of('/project/1/issue/view/gantt').issueView).toBe(
            IssueViewMode.GANTT
        );
        expect(MobileLocation.of('/project/1/issue/12').issueView).toBeNull();
        expect(MobileLocation.of('/project/1/issue/view/unknown')).toMatchObject({
            issueView: null,
            titleKey: 'HOME.TASKS'
        });
    });

    it('does not mistake a longer path for a section', () => {
        expect(MobileLocation.of('/project/1/wikis').tab).toBe(MobileTab.More);
        expect(MobileLocation.of('/messages').tab).toBe(MobileTab.More);
    });
});
