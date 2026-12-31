import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { AclStore } from 'src/app/project/store/acl.store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportCreateService } from '../service/report-create.service';
import { ReportCommandProvider } from './report.command-provider';

describe('ReportCommandProvider', () => {
    const canCreateReport = signal(true);
    const router = { navigate: vi.fn() };
    const creator = { create: vi.fn() };

    beforeEach(() => {
        canCreateReport.set(true);
        vi.clearAllMocks();
        TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot()],
            providers: [
                { provide: AclStore, useValue: { canCreateReport } },
                { provide: Router, useValue: router },
                { provide: ReportCreateService, useValue: creator }
            ]
        });
    });

    const commands = (idProject: number | null) =>
        TestBed.inject(ReportCommandProvider).getCommands({ idProject, issue: null });

    it('opens the reports and creates every kind for a member', () => {
        const [open, ...create] = commands(3);
        open.run();
        create.forEach(command => command.run());

        expect(router.navigate).toHaveBeenCalledWith(['/project', 3, 'report']);
        expect(creator.create.mock.calls).toEqual([
            [3, 'empty'],
            [3, 'ai'],
            [3, 'starter']
        ]);
    });

    it('offers no new report to a viewer', () => {
        canCreateReport.set(false);
        expect(commands(3).map(command => command.id)).toEqual(['report.open']);
    });

    it('offers nothing outside a project', () => {
        expect(commands(null)).toEqual([]);
    });
});
