import { Injector } from '@angular/core';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { SessionService } from '../../auth/service/session.service';
import { CommandPaletteService } from '../../core/command/command-palette.service';
import { IssueCreateService } from '../../issue/service/issue-create.service';
import { I18nService } from '../../shared/i18n/i18n.service';
import { ProjectApi } from '../api/project.api.service';
import { AclStore } from '../store/acl.store';
import { NavigationCommandProvider } from './navigation.command-provider';

describe('NavigationCommandProvider', () => {
    it('opens the new-task dialog of the current project', () => {
        const open = vi.fn();
        const provider = Injector.create({
            providers: [
                { provide: Router, useValue: { navigate: vi.fn() } },
                { provide: ProjectApi, useValue: { load$: () => of([]) } },
                {
                    provide: AclStore,
                    useValue: { canCreateIssue: () => true, canUpdateProject: () => false }
                },
                { provide: CommandPaletteService, useValue: { openHelp: vi.fn() } },
                { provide: SessionService, useValue: { end: vi.fn() } },
                { provide: I18nService, useValue: { instant: (key: string) => key } },
                { provide: IssueCreateService, useValue: { open } },
                { provide: NavigationCommandProvider, useClass: NavigationCommandProvider }
            ]
        }).get(NavigationCommandProvider);

        const command = provider
            .getCommands({ idProject: 7, issue: null })
            .find(candidate => candidate.title === 'COMMAND.ACTION.CREATE_ISSUE');
        void command!.run();

        expect(open).toHaveBeenCalledWith({ idProject: 7 });
    });
});
