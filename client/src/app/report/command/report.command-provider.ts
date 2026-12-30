import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Command, CommandContext, CommandProvider } from 'src/app/core/command/command.model';
import { AclStore } from 'src/app/project/store/acl.store';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { ReportCreateService } from '../service/report-create.service';

@Injectable({ providedIn: 'root' })
export class ReportCommandProvider implements CommandProvider {
    private readonly router = inject(Router);
    private readonly acl = inject(AclStore);
    private readonly i18n = inject(I18nService);
    private readonly creator = inject(ReportCreateService);

    public getCommands({ idProject }: CommandContext): Command[] {
        if (idProject === null) {
            return [];
        }
        const group = this.i18n.instant('REPORT.COMMAND.GROUP');
        const commands: Command[] = [
            {
                id: 'report.open',
                title: this.i18n.instant('REPORT.COMMAND.OPEN'),
                group,
                icon: 'report-analytics',
                keywords: 'report chart statistics',
                modes: ['all', 'navigation'],
                run: () => void this.router.navigate(['/project', idProject, 'report'])
            }
        ];
        if (this.acl.canCreateReport()) {
            commands.push({
                id: 'report.new',
                title: this.i18n.instant('REPORT.COMMAND.NEW'),
                group,
                icon: 'report-analytics',
                keywords: 'report create chart statistics',
                modes: ['all', 'commands'],
                run: () => this.creator.create(idProject)
            });
        }
        return commands;
    }
}
