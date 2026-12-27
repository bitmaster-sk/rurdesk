import {
    ChangeDetectionStrategy,
    Component,
    OnInit,
    computed,
    inject,
    input,
    signal
} from '@angular/core';
import { Project } from '../../model/project.model';
import { GitIntegrationRes, HostType } from '../../model/git-integration.model';
import { GitIntegrationApi } from '../../api/git-integration.api.service';
import { I18nService } from '../../../shared/i18n/i18n.service';
import { AclStore } from '../../store/acl.store';
import { GIT_PROVIDER_BY_TYPE } from '../../constants/git-provider.constants';

@Component({
    selector: 'app-git-integration-list',
    templateUrl: './git-integration-list.component.html',
    styleUrls: ['./git-integration-list.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class GitIntegrationListComponent implements OnInit {
    public readonly project = input.required<Project>();

    private readonly gitIntegrationApi = inject(GitIntegrationApi);
    private readonly i18n = inject(I18nService);
    protected readonly aclStore = inject(AclStore);

    protected readonly integrations = signal<GitIntegrationRes[]>([]);
    private readonly isLoaded = signal(false);
    protected readonly isSettingsOpen = signal(false);
    protected readonly editTarget = signal<GitIntegrationRes | null>(null);
    public readonly canAdd = computed(() => this.integrations().length === 0);
    public readonly addTooltipKey = computed(() =>
        this.canAdd() ? '' : 'GIT_INTEGRATION.LIMIT_REACHED'
    );

    /** What the overview says about this section; `null` until it is known. */
    public readonly summary = computed(() => {
        if (!this.isLoaded()) {
            return null;
        }
        const hosts = this.integrations().map(({ hostType }) => this.providerLabel(hostType));
        return hosts.join(', ') || this.i18n.instant('PROJECT.SECTION.NONE');
    });

    public ngOnInit(): void {
        this.load();
    }

    protected providerIcon(hostType: HostType): string {
        return GIT_PROVIDER_BY_TYPE[hostType]?.icon ?? '';
    }

    protected providerLabel(hostType: HostType): string {
        return GIT_PROVIDER_BY_TYPE[hostType]?.label ?? hostType;
    }

    public onAdd(): void {
        if (!this.canAdd()) return;
        this.editTarget.set(null);
        this.isSettingsOpen.set(true);
    }

    protected onEdit(integration: GitIntegrationRes): void {
        this.editTarget.set(integration);
        this.isSettingsOpen.set(true);
    }

    protected onDelete(integration: GitIntegrationRes): void {
        this.gitIntegrationApi
            .delete$(this.project().idProject, integration.idGitIntegration)
            .subscribe(() => {
                this.integrations.update(list =>
                    list.filter(i => i.idGitIntegration !== integration.idGitIntegration)
                );
            });
    }

    protected onSettingsSaved(saved: GitIntegrationRes): void {
        this.isSettingsOpen.set(false);
        const existing = this.integrations().findIndex(
            i => i.idGitIntegration === saved.idGitIntegration
        );
        if (existing >= 0) {
            this.integrations.update(list =>
                list.map(i => (i.idGitIntegration === saved.idGitIntegration ? saved : i))
            );
        } else {
            this.integrations.update(list => [...list, saved]);
        }
    }

    protected onSettingsCancelled(): void {
        this.isSettingsOpen.set(false);
    }

    private load(): void {
        this.gitIntegrationApi.load$(this.project().idProject).subscribe(list => {
            this.integrations.set(list);
            this.isLoaded.set(true);
        });
    }
}
