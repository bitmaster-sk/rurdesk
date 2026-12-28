import { ConfigurableFocusTrap, ConfigurableFocusTrapFactory } from '@angular/cdk/a11y';
import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    OnDestroy,
    OnInit,
    afterRenderEffect,
    inject,
    output,
    viewChild
} from '@angular/core';
import { Router, isActive } from '@angular/router';
import { AgentConversationUnreadStore } from 'src/app/agent-chat/store/agent-conversation-unread.store';
import { CommandPaletteService } from 'src/app/core/command/command-palette.service';
import { HotkeyService } from 'src/app/core/command/hotkey.service';
import { MessageUnreadStore } from 'src/app/message/store/message-unread.store';
import { NotificationMenuComponent } from 'src/app/notification/components/notification-menu/notification-menu.component';
import { TrackerControlVariant } from 'src/app/shared/tracker/constants/tracker-control-variant.enum';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { ProjectSwitcherVariant } from '../../constants/project-switcher-variant.enum';
import { MobileMenuStore } from '../../store/mobile-menu.store';
import { ProjectContextStore } from '../../store/project-context.store';
import { SideMenuStore } from '../../store/side-menu.store';
import { UnreadBadgeStore } from '../../store/unread-badge.store';

/** Beside the page; on a phone a bottom sheet that holds the focus while it is open. */
@Component({
    selector: 'app-side-menu',
    templateUrl: './side-menu.component.html',
    styleUrls: ['./side-menu.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class SideMenuComponent implements OnInit, OnDestroy {
    /** The sheet closed and the focus has nowhere to go back to. */
    public readonly dismissed = output<void>();

    private readonly router = inject(Router);
    private readonly projectContext = inject(ProjectContextStore);
    private readonly palette = inject(CommandPaletteService);
    private readonly hotkeys = inject(HotkeyService);
    private readonly sideMenuStore = inject(SideMenuStore);
    private readonly mobileMenu = inject(MobileMenuStore);
    private readonly focusTrapFactory = inject(ConfigurableFocusTrapFactory);
    private readonly messageUnread = inject(MessageUnreadStore);
    private readonly agentChatUnread = inject(AgentConversationUnreadStore);
    private readonly unreadBadges = inject(UnreadBadgeStore);

    private readonly menu = viewChild.required<ElementRef<HTMLElement>>('menu');
    private focusTrap: ConfigurableFocusTrap | null = null;

    protected readonly TrackerControlVariant = TrackerControlVariant;
    protected readonly ProjectSwitcherVariant = ProjectSwitcherVariant;

    protected readonly idProject = this.projectContext.idProject;
    protected readonly canUpdateProject = this.projectContext.canUpdateProject;

    protected readonly isOnMessages = isActive('/message', this.router);
    protected readonly isOnAgents = isActive('/agents', this.router);
    protected readonly isOnAgentChat = isActive('/agent-chat', this.router);

    protected readonly isPhone = inject(UiViewportService).isPhone;
    protected readonly isSheetOpen = this.mobileMenu.isOpen;
    protected readonly isCollapsed = this.sideMenuStore.isCollapsed;

    protected readonly messagesBadge = this.unreadBadges.messages;
    protected readonly agentChatBadge = this.unreadBadges.agentChat;

    public constructor() {
        afterRenderEffect(() => {
            if (this.isSheetOpen()) {
                this.holdFocus();
            } else {
                this.releaseFocus();
            }
        });
    }

    public ngOnInit(): void {
        this.messageUnread.load();
        this.agentChatUnread.load();
        this.hotkeys.registerRailToggle({ toggle: () => this.sideMenuStore.toggle() });
    }

    public ngOnDestroy(): void {
        this.hotkeys.registerRailToggle(null);
        this.mobileMenu.close();
        this.releaseFocus();
    }

    protected onDismiss(): void {
        if (this.isSheetOpen()) {
            this.closeSheet();
            this.dismissed.emit();
        }
    }

    protected onNotificationsClosed(): void {
        // Their row is hidden with the menu; a page or a dialog may have taken the focus.
        if (this.isPhone() && (document.activeElement ?? document.body) === document.body) {
            this.dismissed.emit();
        }
    }

    protected onNotifications(notifications: NotificationMenuComponent, row: HTMLElement): void {
        notifications.toggle(row);
        this.closeSheet();
    }

    protected onSearch(): void {
        this.closeSheet();
        this.palette.open();
    }

    protected onToggle(): void {
        this.sideMenuStore.toggle();
    }

    private closeSheet(): void {
        this.mobileMenu.close();
        this.releaseFocus();
    }

    private holdFocus(): void {
        if (!this.focusTrap) {
            const menu = this.menu().nativeElement;
            this.focusTrap = this.focusTrapFactory.create(menu);
            menu.focus({ preventScroll: true });
        }
    }

    /** At once, so that the trap does not pull back the focus that goes elsewhere. */
    private releaseFocus(): void {
        this.focusTrap?.destroy();
        this.focusTrap = null;
    }
}
