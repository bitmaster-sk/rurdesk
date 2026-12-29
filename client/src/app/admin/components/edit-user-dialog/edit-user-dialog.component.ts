import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    input,
    model,
    output,
    signal
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, Validators } from '@angular/forms';
import { forkJoin, map } from 'rxjs';
import { ToastNotificationService } from 'src/app/core/toast-notification.service';
import { Color } from 'src/app/shared/color/color';
import { Initials } from 'src/app/shared/avatar/initials';
import { AgentEffortConverter } from 'src/app/agent/converter/agent-effort.converter';
import { AdminSsoApi } from '../../api/admin-sso.api.service';
import { AdminUserApi } from '../../api/admin-user.api.service';
import { AgentGatewayApi } from '../../api/agent-gateway.api.service';
import { AdminUpdateUserReq, AdminUser } from '../../model/admin-user.model';
import { AgentGateway, CreateAgentGatewayReq } from '../../model/agent-gateway.model';
import { SsoIdentity } from '../../model/admin-sso.model';
import { ApiError } from 'src/app/shared/model/api-error.model';
import { AgentRunDefaultsMode } from '../../constants/agent-run-defaults-mode.enum';
import { AgentStageDefaultsFormBuilder } from '../../util/agent-stage-defaults-form';
import { SettingsStore } from 'src/app/core/settings/settings.store';

/**
 * EditUserDialogComponent edits an existing user — same shape as create but the
 * agent flag is fixed (shown read-only). An agent edits only its name; a human also
 * edits email and the admin flag, and an admin may set a new password for a human.
 */
@Component({
    selector: 'app-edit-user-dialog',
    templateUrl: './edit-user-dialog.component.html',
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class EditUserDialogComponent {
    private readonly fb = inject(FormBuilder);
    private readonly adminUserApi = inject(AdminUserApi);
    private readonly agentGatewayApi = inject(AgentGatewayApi);
    private readonly adminSsoApi = inject(AdminSsoApi);
    private readonly sToast = inject(ToastNotificationService);
    protected readonly settingsStore = inject(SettingsStore);

    public readonly user = input<AdminUser | null>(null);
    public readonly users = input<AdminUser[]>([]);
    public readonly visible = model<boolean>(false);
    public readonly updated = output<void>();

    protected readonly AgentRunDefaultsMode = AgentRunDefaultsMode;
    protected readonly isSaving = signal(false);
    protected readonly identities = signal<SsoIdentity[]>([]);
    protected readonly moveTarget = signal<number | null>(null);
    protected readonly moveTargets = computed(() => {
        const idUser = this.user()?.idUser;
        return this.users().filter(
            candidate =>
                candidate.idUser !== idUser &&
                !candidate.isAgent &&
                !candidate.isBreakGlass &&
                candidate.isActive
        );
    });
    protected readonly isAgent = computed(() => this.user()?.isAgent ?? false);
    protected readonly canBeBreakGlass = computed(() => {
        const user = this.user();
        return (
            !!user &&
            (user.isBreakGlass ||
                (!user.isAgent &&
                    user.isAdmin &&
                    user.isActive &&
                    !user.isPasswordless &&
                    !user.hasSsoIdentity))
        );
    });
    // The agent's existing gateway, loaded on open. null = agent has none yet
    // (URL is then managed in the keys window, not here).
    protected readonly gateway = signal<AgentGateway | null>(null);

    protected readonly form = this.fb.group({
        name: ['', [Validators.required, Validators.maxLength(250)]],
        // Read-only — the agent flag can't change after creation.
        isAgent: [{ value: false, disabled: true }],
        email: ['', [Validators.email, Validators.maxLength(250)]],
        isAdmin: [false],
        isBreakGlass: [false],
        gatewayUrl: ['', [Validators.maxLength(2000)]],
        modelOverride: [null as string | null],
        stageDefaults: AgentStageDefaultsFormBuilder.buildForAgent(),
        colorAvatarBg: [''],
        avatarInitials: ['', [Validators.maxLength(2)]],
        newPassword: ['', [Validators.minLength(5), Validators.maxLength(100)]]
    });

    protected readonly chosenModel = toSignal(this.form.controls.modelOverride.valueChanges, {
        initialValue: null
    });
    protected readonly usedModel = computed(() => {
        const chosen = this.chosenModel();
        return chosen && this.gateway()?.models.includes(chosen)
            ? chosen
            : (this.gateway()?.modelDefault ?? null);
    });
    protected readonly effortLevels = computed(() =>
        AgentEffortConverter.levels(this.usedModel(), this.gateway())
    );

    private readonly nameValue = toSignal(this.form.controls.name.valueChanges, {
        initialValue: ''
    });

    protected readonly autoInitials = computed(() => Initials.fromName(this.nameValue() ?? ''));

    public constructor() {
        this.form.controls.modelOverride.valueChanges
            .pipe(takeUntilDestroyed())
            .subscribe(() =>
                AgentStageDefaultsFormBuilder.dropUnavailableEfforts(
                    this.form.controls.stageDefaults,
                    this.effortLevels()
                )
            );
        // Re-seed the form whenever a different user is opened for editing.
        effect(() => {
            const user = this.user();
            if (!this.visible() || !user) {
                return;
            }
            this.form.reset({
                name: user.name,
                isAgent: user.isAgent,
                email: user.email,
                isAdmin: user.isAdmin,
                isBreakGlass: user.isBreakGlass,
                gatewayUrl: '',
                colorAvatarBg: user.colorAvatarBg,
                avatarInitials: user.avatarInitials ?? '',
                newPassword: ''
            });
            this.loadIdentities(user);
            const email = this.form.controls.email;
            const gatewayUrl = this.form.controls.gatewayUrl;
            if (user.isAgent) {
                email.clearValidators();
                // Gateway URL is editable only once the gateway exists; required then.
                this.gateway.set(null);
                this.agentGatewayApi.load$(user.idUser).subscribe(gw => {
                    this.gateway.set(gw);
                    if (gw) {
                        gatewayUrl.setValue(gw.gatewayUrl);
                        this.form.controls.modelOverride.setValue(gw.modelOverride);
                        AgentStageDefaultsFormBuilder.patch(
                            this.form.controls.stageDefaults,
                            gw.stageDefaults
                        );
                        gatewayUrl.setValidators([Validators.required, Validators.maxLength(2000)]);
                    } else {
                        gatewayUrl.clearValidators();
                    }
                    gatewayUrl.updateValueAndValidity();
                });
            } else {
                email.setValidators([
                    Validators.required,
                    Validators.email,
                    Validators.maxLength(250)
                ]);
                gatewayUrl.clearValidators();
            }
            email.updateValueAndValidity();
            gatewayUrl.updateValueAndValidity();
        });
    }

    protected onSubmit(): void {
        const user = this.user();
        if (!user || this.form.invalid) {
            this.form.markAllAsTouched();
            return;
        }
        const value = this.form.getRawValue();
        const req: AdminUpdateUserReq = user.isAgent
            ? {
                  name: value.name!.trim(),
                  colorAvatarBg: value.colorAvatarBg!,
                  avatarInitials: value.avatarInitials?.trim() ?? ''
              }
            : {
                  name: value.name!.trim(),
                  email: value.email!.trim(),
                  isAdmin: value.isAdmin!,
                  colorAvatarBg: value.colorAvatarBg!,
                  avatarInitials: value.avatarInitials?.trim() ?? ''
              };
        if (!user.isAgent && value.isBreakGlass !== user.isBreakGlass) {
            req.isBreakGlass = value.isBreakGlass!;
        }

        // For an agent with an existing gateway, save a changed URL alongside the name.
        const gw = this.gateway();
        const gatewayReq: CreateAgentGatewayReq = {
            gatewayUrl: value.gatewayUrl!.trim(),
            modelOverride: value.modelOverride ?? null,
            stageDefaults: AgentStageDefaultsFormBuilder.toOptions(this.form.controls.stageDefaults)
        };
        const calls: ReturnType<AdminUserApi['update$']>[] = [
            this.adminUserApi.update$(user.idUser, req)
        ];
        if (user.isAgent && gw && gatewayReq.gatewayUrl && this.isGatewayChanged(gw, gatewayReq)) {
            calls.push(
                this.agentGatewayApi.update$(user.idUser, gatewayReq).pipe(map(() => void 0))
            );
        }
        if (!user.isAgent && value.newPassword) {
            calls.push(this.adminUserApi.setPassword$(user.idUser, value.newPassword));
        }

        this.isSaving.set(true);
        forkJoin(calls).subscribe({
            next: () => {
                this.updated.emit();
                this.isSaving.set(false);
                this.visible.set(false);
            },
            error: () => {
                this.isSaving.set(false);
                this.sToast.showError('ADMIN.ACTION_FAILED');
            }
        });
    }

    private isGatewayChanged(gw: AgentGateway, req: CreateAgentGatewayReq): boolean {
        return (
            req.gatewayUrl !== gw.gatewayUrl ||
            req.modelOverride !== gw.modelOverride ||
            !AgentStageDefaultsFormBuilder.isEqual(req.stageDefaults ?? {}, gw.stageDefaults)
        );
    }

    protected onUnlinkIdentity(): void {
        const user = this.user();
        if (!user) {
            return;
        }
        this.adminSsoApi.unlinkIdentity$(user.idUser).subscribe({
            next: identities => {
                this.identities.set(identities);
                this.updated.emit();
            },
            error: (err: unknown) =>
                this.sToast.showError(ApiError.translateKeyOf(err) ?? 'ADMIN.ACTION_FAILED')
        });
    }

    protected onMoveIdentity(): void {
        const user = this.user();
        const idTargetUser = this.moveTarget();
        if (!user || idTargetUser === null) {
            return;
        }
        this.adminSsoApi.moveIdentity$(user.idUser, { idTargetUser }).subscribe({
            next: () => {
                this.updated.emit();
                this.visible.set(false);
            },
            error: (err: unknown) =>
                this.sToast.showError(ApiError.translateKeyOf(err) ?? 'ADMIN.ACTION_FAILED')
        });
    }

    private loadIdentities(user: AdminUser): void {
        this.identities.set([]);
        this.moveTarget.set(null);
        if (!user.hasSsoIdentity) {
            return;
        }
        this.adminSsoApi.loadIdentities$(user.idUser).subscribe({
            next: identities => this.identities.set(identities),
            error: () => this.identities.set([])
        });
    }

    protected onShuffleColor(): void {
        this.form.controls.colorAvatarBg.setValue(Color.randomAvatarBg());
    }

    protected onCancel(): void {
        this.visible.set(false);
    }
}
