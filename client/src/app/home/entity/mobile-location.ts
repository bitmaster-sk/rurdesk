import { IssueViewMode } from 'src/app/issue/constants/issue-view-modes.enum';
import { MobileTab } from '../constants/mobile-tab.enum';

interface Section {
    pattern: RegExp;
    tab: MobileTab;
    titleKey: string;
}

const ISSUE_VIEW_URL = /^\/project\/\d+\/issue\/view\/([\w-]+)$/;
const CONVERSATION_URL = /^(?:\/message\/\d+\/\d+\/view|\/agent-chat\/\d+)$/;
const AGENT_CHAT_URL = /^\/agent-chat$/;
const ISSUE_DETAIL_URL = /^\/project\/\d+\/issue\/[1-9]\d*$/;

const ISSUE_VIEW_TITLES: Record<IssueViewMode, string> = {
    [IssueViewMode.TABLE]: 'HOME.TABLE',
    [IssueViewMode.KANBAN]: 'HOME.BOARD',
    [IssueViewMode.CALENDAR]: 'HOME.CALENDAR',
    [IssueViewMode.GANTT]: 'HOME.GANTT'
};

const SECTIONS: Section[] = [
    { pattern: /^\/project\/\d+\/issue\b/, tab: MobileTab.Tasks, titleKey: 'HOME.TASKS' },
    { pattern: /^\/project\/\d+\/wiki\b/, tab: MobileTab.Wiki, titleKey: 'HOME.WIKI' },
    { pattern: /^\/message\b/, tab: MobileTab.Messages, titleKey: 'HOME.MESSAGES' },
    { pattern: /^\/agents\/runs\b/, tab: MobileTab.More, titleKey: 'AGENT_OPS.RUNS.TITLE' },
    { pattern: /^\/agents\b/, tab: MobileTab.More, titleKey: 'AGENT_OPS.MENU_LABEL' },
    { pattern: /^\/agent-chat\b/, tab: MobileTab.AgentChat, titleKey: 'AGENT_CHAT.MENU_LABEL' },
    { pattern: /^\/project\/\d+\/release\b/, tab: MobileTab.More, titleKey: 'HOME.RELEASES' },
    { pattern: /^\/project\/\d+\/report\b/, tab: MobileTab.More, titleKey: 'HOME.REPORTS' },
    { pattern: /^\/project\/\d+\/settings\b/, tab: MobileTab.More, titleKey: 'PROJECT.SETTINGS' },
    { pattern: /^\/admin\/settings\b/, tab: MobileTab.More, titleKey: 'ADMIN.SETTINGS' },
    { pattern: /^\/admin\/skills\b/, tab: MobileTab.More, titleKey: 'SKILL.TITLE' },
    { pattern: /^\/admin\b/, tab: MobileTab.More, titleKey: 'ADMIN.USERS' },
    { pattern: /^\/user\/settings\b/, tab: MobileTab.More, titleKey: 'USER.SETTINGS' },
    { pattern: /^\/user\b/, tab: MobileTab.More, titleKey: 'USER.MY_PAGE' }
];

/** Where a page belongs in the navigation of a phone. */
export class MobileLocation {
    public readonly tab: MobileTab;

    /** The menu item of the page. */
    public readonly titleKey: string;

    /** An open chat or task, which needs the bottom of the screen for its composer. */
    public readonly isConversation: boolean;

    /** An open chat or task, whose header takes the place of the top bar. */
    public readonly hasOwnHeader: boolean;

    /** The open view of the tasks. */
    public readonly issueView: IssueViewMode | null;

    private constructor(url: string) {
        const [path, query = ''] = url.split('#')[0].split('?');
        const section = SECTIONS.find(({ pattern }) => pattern.test(path));
        const isNewChat = AGENT_CHAT_URL.test(path) && new URLSearchParams(query).has('new');
        this.tab = section?.tab ?? MobileTab.More;
        this.issueView = MobileLocation.issueViewOf(path);
        this.titleKey = this.issueView
            ? ISSUE_VIEW_TITLES[this.issueView]
            : (section?.titleKey ?? 'HOME.OVERVIEW');
        this.hasOwnHeader = CONVERSATION_URL.test(path) || ISSUE_DETAIL_URL.test(path);
        this.isConversation = this.hasOwnHeader || isNewChat;
    }

    public static of(url: string): MobileLocation {
        return new MobileLocation(url);
    }

    private static issueViewOf(path: string): IssueViewMode | null {
        const view = ISSUE_VIEW_URL.exec(path)?.[1];
        return Object.values(IssueViewMode).find(mode => mode === view) ?? null;
    }
}
