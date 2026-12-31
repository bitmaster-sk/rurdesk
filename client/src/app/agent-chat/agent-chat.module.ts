import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import {
    IconAdjustmentsHorizontal,
    IconArrowLeft,
    IconBooks,
    IconClipboardList,
    IconCode,
    IconPin,
    IconPinned,
    IconPlus,
    IconRobot,
    IconTrash,
    IconX,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { AgentModule } from '../agent/agent.module';
import { AgentDialogueModule } from '../agent-dialogue/agent-dialogue.module';
import { CoreModule } from '../core/core.module';
import { MessageModule } from '../message/message.module';
import { SharedModule } from '../shared/shared.module';
import { AgentChatRoutingModule } from './agent-chat-routing.module';
import { ConversationHeaderComponent } from './components/conversation-header/conversation-header.component';
import { ConversationListComponent } from './components/conversation-list/conversation-list.component';
import { NewConversationComponent } from './components/new-conversation/new-conversation.component';
import { TaskDraftCardComponent } from './components/task-draft-card/task-draft-card.component';
import { TaskDraftDialogComponent } from './components/task-draft-dialog/task-draft-dialog.component';
import { AgentChatPage } from './pages/agent-chat/agent-chat.page';

@NgModule({
    declarations: [
        AgentChatPage,
        ConversationListComponent,
        ConversationHeaderComponent,
        NewConversationComponent,
        TaskDraftCardComponent,
        TaskDraftDialogComponent
    ],
    imports: [
        // Before MessageModule, whose own routes would otherwise be tried first.
        AgentChatRoutingModule,
        CoreModule,
        AgentModule,
        AgentDialogueModule,
        SharedModule,
        MessageModule,
        FormsModule,
        ReactiveFormsModule,
        TablerIconComponent
    ],
    providers: [
        provideTablerIcons({
            IconAdjustmentsHorizontal,
            IconArrowLeft,
            IconBooks,
            IconClipboardList,
            IconCode,
            IconPin,
            IconPinned,
            IconPlus,
            IconRobot,
            IconTrash,
            IconX
        })
    ]
})
export class AgentChatModule {}
