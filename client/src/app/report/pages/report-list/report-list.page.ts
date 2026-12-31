import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { AclStore } from 'src/app/project/store/acl.store';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';
import { ReportApi } from '../../api/report.api.service';
import { ReportSummary } from '../../model/report.model';
import { ReportCreateService } from '../../service/report-create.service';

@Component({
    selector: 'app-report-list',
    templateUrl: './report-list.page.html',
    host: { class: 'block h-full overflow-y-auto' },
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReportListPage {
    private readonly api = inject(ReportApi);
    private readonly creator = inject(ReportCreateService);
    protected readonly acl = inject(AclStore);

    protected readonly idProject = Number(
        inject(ActivatedRoute).snapshot.paramMap.get('idProject')
    );
    protected readonly reports = signal<ReportSummary[] | null>(null);
    protected readonly hasFailed = signal(false);
    protected readonly isCreating = this.creator.isBusy;

    protected readonly newReports: UiMenuItem[] = [
        {
            labelKey: 'REPORT.NEW_EMPTY',
            icon: 'plus',
            command: () => this.creator.create(this.idProject, 'empty')
        },
        {
            labelKey: 'REPORT.NEW_AI',
            icon: 'sparkles',
            command: () => this.onNewWithAi()
        },
        {
            labelKey: 'REPORT.NEW_STARTER',
            icon: 'report-analytics',
            command: () => this.creator.create(this.idProject, 'starter')
        }
    ];

    public constructor() {
        this.load();
    }

    protected onNewWithAi(): void {
        this.creator.create(this.idProject, 'ai');
    }

    protected load(): void {
        this.hasFailed.set(false);
        this.api.load$(this.idProject).subscribe({
            next: reports => this.reports.set(reports),
            error: () => this.hasFailed.set(true)
        });
    }
}
