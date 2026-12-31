import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Command, CommandContext, CommandProvider } from 'src/app/core/command/command.model';
import { AclStore } from 'src/app/project/store/acl.store';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { ReportContent, ReportCreateService } from '../service/report-create.service';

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
            const create = (id: string, key: string, content: ReportContent): Command => ({
                id,
                title: this.i18n.instant(`REPORT.COMMAND.${key}`),
                group,
                icon: 'report-analytics',
                keywords: 'report create chart statistics ai agent',
                modes: ['all', 'commands'],
                run: () => this.creator.create(idProject, content)
            });
            commands.push(
                create('report.new-empty', 'NEW_EMPTY', 'empty'),
                create('report.new-ai', 'NEW_AI', 'ai'),
                create('report.new', 'NEW', 'starter')
            );
        }
        return commands;
    }
}
