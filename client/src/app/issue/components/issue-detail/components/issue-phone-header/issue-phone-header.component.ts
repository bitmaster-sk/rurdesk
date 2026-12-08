import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { User } from 'src/app/auth/model/user.model';
import { IssueType } from 'src/app/issue-type/model/issue-type.model';
import { IssueInfoSection } from 'src/app/issue/constants/issue-info-section.enum';
import { IssueDetailsRequest } from 'src/app/issue/entity/issue-details-request.entity';
import { Issue } from 'src/app/issue/model/issue.model';
import { IssueSeverity } from 'src/app/severity/model/issue-severity.model';
import { IssueState } from 'src/app/state/model/issue-state.model';

/** The read-only head of a task on a phone; every part of it opens the Details. */
@Component({
    selector: 'app-issue-phone-header',
    templateUrl: './issue-phone-header.component.html',
    styleUrls: ['./issue-phone-header.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class IssuePhoneHeaderComponent {
    public readonly issue = input.required<Issue>();
    public readonly states = input<IssueState[]>([]);
    public readonly severities = input<IssueSeverity[]>([]);
    public readonly issueTypes = input<IssueType[]>([]);
    public readonly usersMap = input<Map<number, User>>(new Map());

    public readonly detailsRequested = output<IssueDetailsRequest>();

    protected readonly Section = IssueInfoSection;

    protected readonly state = computed(() =>
        this.states().find(state => state.idState === this.issue().idState)
    );

    protected readonly severity = computed(() =>
        this.severities().find(severity => severity.idSeverity === this.issue().idSeverity)
    );

    protected readonly issueType = computed(() =>
        this.issueTypes().find(type => type.idIssueType === this.issue().idIssueType)
    );

    protected readonly assignee = computed(() => {
        const idUser = this.issue().assignedTo;
        return idUser == null ? null : (this.usersMap().get(idUser) ?? null);
    });

    protected onRequest(section: IssueInfoSection, event: Event): void {
        this.detailsRequested.emit({ section, origin: event.currentTarget as HTMLElement });
    }
}
