import { NgModule } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import {
    IconBrain,
    IconPlayerStop,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { AgentModule } from '../agent/agent.module';
import { CoreModule } from '../core/core.module';
import { MessageModule } from '../message/message.module';
import { SharedModule } from '../shared/shared.module';
import { AgentPickerComponent } from './components/agent-picker/agent-picker.component';
import { ChatModelSettingsComponent } from './components/chat-model-settings/chat-model-settings.component';
import { ChatRowComponent } from './components/chat-row/chat-row.component';
import { ChatThinkingComponent } from './components/chat-thinking/chat-thinking.component';
import { ChatThinkingPillComponent } from './components/chat-thinking-pill/chat-thinking-pill.component';
import { DialogueThreadComponent } from './components/dialogue-thread/dialogue-thread.component';

/** The dialogue of a user with an agent, without routes: the agent chat and the report editor use it. */
@NgModule({
    declarations: [
        AgentPickerComponent,
        ChatModelSettingsComponent,
        ChatRowComponent,
        ChatThinkingComponent,
        ChatThinkingPillComponent,
        DialogueThreadComponent
    ],
    imports: [
        CoreModule,
        AgentModule,
        SharedModule,
        MessageModule,
        ReactiveFormsModule,
        TablerIconComponent
    ],
    exports: [
        AgentPickerComponent,
        ChatModelSettingsComponent,
        ChatRowComponent,
        ChatThinkingComponent,
        ChatThinkingPillComponent,
        DialogueThreadComponent
    ],
    providers: [provideTablerIcons({ IconBrain, IconPlayerStop })]
})
export class AgentDialogueModule {}
