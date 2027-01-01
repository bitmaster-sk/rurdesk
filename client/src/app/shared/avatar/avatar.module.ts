import { NgModule } from '@angular/core';
import { AvatarComponent } from './avatar.component';
import { ProjectAvatarComponent } from './project-avatar.component';

@NgModule({
    declarations: [AvatarComponent, ProjectAvatarComponent],
    exports: [AvatarComponent, ProjectAvatarComponent]
})
export class AvatarModule {}
