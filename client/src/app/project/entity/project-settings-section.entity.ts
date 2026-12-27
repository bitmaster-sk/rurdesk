import { Signal } from '@angular/core';

export type ProjectSettingsPath =
    | 'general'
    | 'states'
    | 'severities'
    | 'types'
    | 'tags'
    | 'custom-fields'
    | 'members'
    | 'git'
    | 'state-changes'
    | 'skills';

export interface ProjectSettingsSection {
    path: ProjectSettingsPath;
    icon: string;
    titleKey: string;
}

/** A section as the overview lists it. */
export interface ProjectSettingsLink extends ProjectSettingsSection {
    summary: string | null;
}

/** A panel that tells the overview what is in it. */
export interface SummarizedPanel {
    summary: Signal<string | null>;
}
