import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';
import { LastConversationGuard } from './guards/last-conversation.guard';
import { MessagePage } from './pages/message/message.page';

const routes: Routes = [
    // Not an empty path: the modules that import this one would inherit it.
    {
        path: 'list',
        component: MessagePage,
        canActivate: [LastConversationGuard.canActivateList]
    },
    { path: ':idRecipient/:idMessageRecipientType/view', component: MessagePage }
];

@NgModule({
    imports: [RouterModule.forChild(routes)],
    exports: [RouterModule]
})
export class MessageRoutingModule {}
