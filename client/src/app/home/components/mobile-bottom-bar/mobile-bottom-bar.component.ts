import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { IssueViewMode } from 'src/app/issue/constants/issue-view-modes.enum';
import { IssueLastViewStorage } from 'src/app/issue/util/issue-last-view.storage';
import { MobileTab } from '../../constants/mobile-tab.enum';
import { MobileLocation } from '../../entity/mobile-location';
import { ProjectContextStore } from '../../store/project-context.store';
import { UnreadBadgeStore } from '../../store/unread-badge.store';

/** Main navigation at the bottom of a phone. */
@Component({
    selector: 'app-mobile-bottom-bar',
    templateUrl: './mobile-bottom-bar.component.html',
    styleUrls: ['./mobile-bottom-bar.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class MobileBottomBarComponent {
    public readonly location = input.required<MobileLocation>();

    /** The rest of the menu was asked for. */
    public readonly more = output<void>();

    private readonly unreadBadges = inject(UnreadBadgeStore);

    protected readonly MobileTab = MobileTab;

    protected readonly idProject = inject(ProjectContextStore).idProject;
    protected readonly messagesBadge = this.unreadBadges.messages;
    protected readonly agentChatBadge = this.unreadBadges.agentChat;

    protected readonly tab = computed(() => this.location().tab);

    /** The open view, else the one used last; read again on every navigation. */
    protected readonly tasksLink = computed(() => {
        const idProject = this.idProject();
        const view =
            this.location().issueView ??
            (idProject === null ? null : IssueLastViewStorage.load(idProject)) ??
            IssueViewMode.TABLE;
        return ['/project', idProject, 'issue', 'view', view];
    });
}
