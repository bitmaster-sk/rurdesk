import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ReportAgentStore } from '../../store/report-agent.store';
import { ReportStore } from '../../store/report.store';

/** Offers the unfinished content of the dialogue that is not in the editor. */
@Component({
    selector: 'app-report-draft-offer',
    templateUrl: './report-draft-offer.component.html',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ReportDraftOfferComponent {
    protected readonly agent = inject(ReportAgentStore);
    protected readonly report = inject(ReportStore);
}
