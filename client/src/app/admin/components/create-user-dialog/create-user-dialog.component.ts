import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    model,
    output,
    signal
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, Validators } from '@angular/forms';
import { ToastNotificationService } from 'src/app/core/toast-notification.service';
import { Color } from 'src/app/shared/color/color';
import { Initials } from 'src/app/shared/avatar/initials';
import { AdminUserApi } from '../../api/admin-user.api.service';
import { AgentGatewayApi } from '../../api/agent-gateway.api.service';
import {
    AdminCreateUserReq,
    AdminCreateUserRes,
    UserCreatedEvent
} from '../../model/admin-user.model';
import { CreateAgentGatewayReq } from '../../model/agent-gateway.model';
import { AgentRunDefaultsMode } from '../../constants/agent-run-defaults-mode.enum';
import { AgentStageDefaultsFormBuilder } from '../../util/agent-stage-defaults-form';
import { SettingsStore } from 'src/app/core/settings/settings.store';

/**
 * CreateUserDialogComponent creates a human user or an agent. When "Is agent" is on, email and
 * password are hidden (the backend auto-generates a synthetic email and mints an API key);
 * the parent reveals the returned rawKey once. Project assignment is done separately via the
 * project members page.
 */
@Component({
    selector: 'app-create-user-dialog',
    templateUrl: './create-user-dialog.component.html',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class CreateUserDialogComponent {
    private readonly fb = inject(FormBuilder);
    private readonly adminUserApi = inject(AdminUserApi);
    private readonly agentGatewayApi = inject(AgentGatewayApi);
    private readonly sToast = inject(ToastNotificationService);
    protected readonly settingsStore = inject(SettingsStore);

    public readonly visible = model<boolean>(false);
    public readonly created = output<UserCreatedEvent>();

    protected readonly AgentRunDefaultsMode = AgentRunDefaultsMode;
    protected readonly isSaving = signal(false);

    protected readonly form = this.fb.group({
        name: ['', [Validators.required, Validators.maxLength(250)]],
        isAgent: [false],
        isAdmin: [false],
        email: ['', [Validators.email, Validators.maxLength(250)]],
        password: ['', [Validators.minLength(5), Validators.maxLength(100)]],
        // Optional: when set on an agent, its gateway is created in the same step.
        gatewayUrl: ['', [Validators.maxLength(2000)]],
        stageDefaults: AgentStageDefaultsFormBuilder.buildForAgent(),
        colorAvatarBg: [Color.randomAvatarBg()],
        avatarInitials: ['', [Validators.maxLength(2)]]
    });

    private readonly nameValue = toSignal(this.form.controls.name.valueChanges, {
        initialValue: ''
    });

    protected readonly autoInitials = computed(() => Initials.fromName(this.nameValue() ?? ''));

    public constructor() {
        // Re-apply the email/password/gateway validators whenever the agent flag
        // flips. Driven off the control's valueChanges (not a DOM event) so it
        // always runs AFTER the value is written to the model, which a native
        // checkbox's change event doesn't guarantee.
        this.form.controls.isAgent.valueChanges
            .pipe(takeUntilDestroyed())
            .subscribe(() => this.onToggleBot());
    }

    protected onToggleBot(): void {
        const isAgent = this.form.controls.isAgent.value;
        const email = this.form.controls.email;
        const password = this.form.controls.password;
        const gatewayUrl = this.form.controls.gatewayUrl;
        if (isAgent) {
            email.clearValidators();
            password.clearValidators();
            // An agent is only useful with a gateway — its URL is required so the
            // Tracker → Gateway token is created alongside the agent.
            gatewayUrl.setValidators([Validators.required, Validators.maxLength(2000)]);
        } else {
            email.setValidators([Validators.required, Validators.email, Validators.maxLength(250)]);
            password.setValidators([
                Validators.required,
                Validators.minLength(5),
                Validators.maxLength(100)
            ]);
            gatewayUrl.clearValidators();
        }
        email.updateValueAndValidity();
        password.updateValueAndValidity();
        gatewayUrl.updateValueAndValidity();
    }

    protected onSubmit(): void {
        if (this.form.invalid) {
            this.form.markAllAsTouched();
            return;
        }
        const value = this.form.getRawValue();
        const req: AdminCreateUserReq = value.isAgent!
            ? {
                  name: value.name!,
                  isAgent: true,
                  colorAvatarBg: value.colorAvatarBg!,
                  avatarInitials: value.avatarInitials?.trim() ?? ''
              }
            : {
                  name: value.name!,
                  isAgent: false,
                  email: value.email!,
                  password: value.password!,
                  isAdmin: value.isAdmin!,
                  colorAvatarBg: value.colorAvatarBg!,
                  avatarInitials: value.avatarInitials?.trim() ?? ''
              };

        const gatewayReq: CreateAgentGatewayReq = {
            gatewayUrl: value.isAgent ? (value.gatewayUrl ?? '').trim() : '',
            stageDefaults: AgentStageDefaultsFormBuilder.toOptions(this.form.controls.stageDefaults)
        };

        this.isSaving.set(true);
        this.adminUserApi.insert$(req).subscribe({
            next: res => {
                if (gatewayReq.gatewayUrl) {
                    this.createGatewayThenFinish(res, gatewayReq);
                } else {
                    this.finish({ user: res, gatewayToken: null });
                }
            },
            error: () => this.isSaving.set(false)
        });
    }

    // One-shot: the agent exists, now register its gateway so the keys window can
    // reveal both tokens at once. A gateway failure is non-fatal — the bot is
    // already created, so we still open the keys window (token can be added there).
    private createGatewayThenFinish(
        user: AdminCreateUserRes,
        gatewayReq: CreateAgentGatewayReq
    ): void {
        this.agentGatewayApi.insert$(user.idUser, gatewayReq).subscribe({
            next: gw => this.finish({ user, gatewayToken: gw.trackerToGatewayToken }),
            error: () => {
                this.sToast.showError('AGENT_API_KEY.GATEWAY_CREATE_FAILED');
                this.finish({ user, gatewayToken: null });
            }
        });
    }

    private finish(event: UserCreatedEvent): void {
        this.created.emit(event);
        this.isSaving.set(false);
        this.close();
    }

    protected onShuffleColor(): void {
        this.form.controls.colorAvatarBg.setValue(Color.randomAvatarBg());
    }

    protected onCancel(): void {
        this.close();
    }

    private close(): void {
        this.form.reset({
            isAgent: false,
            isAdmin: false,
            colorAvatarBg: Color.randomAvatarBg(),
            avatarInitials: ''
        });
        this.onToggleBot();
        this.visible.set(false);
    }
}
