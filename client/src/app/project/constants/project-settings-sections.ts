import { ProjectSettingsSection } from '../entity/project-settings-section.entity';

/** The sections of the project settings in the order of the page; `path` is a part of the address. */
export const PROJECT_SETTINGS_SECTIONS: readonly ProjectSettingsSection[] = [
    { path: 'general', icon: 'settings', titleKey: 'PROJECT.GENERAL' },
    { path: 'states', icon: 'flag', titleKey: 'STATE.PLURAL' },
    { path: 'severities', icon: 'alert-triangle', titleKey: 'SEVERITY.PLURAL' },
    { path: 'types', icon: 'category', titleKey: 'ISSUE_TYPE.PLURAL' },
    { path: 'tags', icon: 'tag', titleKey: 'TAG.PLURAL' },
    { path: 'custom-fields', icon: 'list-details', titleKey: 'CUSTOM_FIELD.PLURAL' },
    { path: 'members', icon: 'users', titleKey: 'PROJECT.MEMBERS.TITLE' },
    { path: 'git', icon: 'git-branch', titleKey: 'GIT_INTEGRATION.PLURAL' },
    { path: 'state-changes', icon: 'settings-automation', titleKey: 'WORKFLOW.STATE_MAP.TITLE' },
    { path: 'skills', icon: 'sparkles', titleKey: 'AGENT.SKILLS.TITLE' }
];

/** Marks a history entry opened from the overview, so the arrow back knows it can step back. */
export const FROM_OVERVIEW_STATE = { isFromOverview: true };
