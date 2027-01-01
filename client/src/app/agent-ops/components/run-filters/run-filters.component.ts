import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { User } from 'src/app/auth/model/user.model';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { Project } from 'src/app/project/model/project.model';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { RUN_STATES, RunKind } from '../../constants/run-list.enum';
import { AgentRunListConverter } from '../../converter/agent-run-list.converter';
import { RunFilterConverter } from '../../converter/run-filter.converter';
import { RunFilter } from '../../entity/run-filter.entity';

interface FilterOption {
    value: string | number | null;
    label: string;
    avatar?: { color: string; initials?: string | null };
    project?: Project;
    state?: AgentState;
}

interface FilterField {
    /** The property of the filter the field changes. */
    name: 'idUserAgent' | 'idProject' | 'state' | 'kind';
    testId: string;
    label: string;
    options: FilterOption[];
}

const TEXT = 'AGENT_OPS.RUNS.FILTER';

@Component({
    selector: 'app-run-filters',
    templateUrl: './run-filters.component.html',
    styleUrls: ['./run-filters.component.scss'],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class RunFiltersComponent {
    public readonly filter = input.required<RunFilter>();
    public readonly users = input.required<User[]>();

    public readonly filterChange = output<RunFilter>();

    private readonly projectContext = inject(ProjectContextStore);
    private readonly i18n = inject(I18nService);

    /** Changes when the translations arrive, which may be after the page. */
    private readonly translations = toSignal(
        this.i18n.get$(`${TEXT}.LABEL`).pipe(catchError(() => of(null)))
    );

    protected readonly isLimited = computed(() => RunFilterConverter.isLimited(this.filter()));

    protected readonly fields = computed<FilterField[]>(() => {
        this.translations();
        const { view, idUserAgent, idProject } = this.filter();
        const agents = this.users().filter(user => user.isAgent || user.idUser === idUserAgent);
        return [
            {
                name: 'idUserAgent',
                testId: 'runs-filter-agent',
                label: `${TEXT}.AGENT`,
                options: this.withAll(
                    `${TEXT}.ALL_AGENTS`,
                    this.withUnknown(
                        agents.map(user => ({
                            value: user.idUser,
                            label: user.name,
                            avatar: { color: user.colorAvatarBg, initials: user.avatarInitials }
                        })),
                        idUserAgent,
                        `${TEXT}.UNKNOWN_AGENT`
                    )
                )
            },
            {
                name: 'idProject',
                testId: 'runs-filter-project',
                label: `${TEXT}.PROJECT`,
                options: this.withAll(
                    `${TEXT}.ALL_PROJECTS`,
                    this.withUnknown(
                        this.projectContext.projects().map(project => ({
                            value: project.idProject,
                            label: project.name,
                            project
                        })),
                        idProject,
                        `${TEXT}.UNKNOWN_PROJECT`
                    )
                )
            },
            {
                name: 'state',
                testId: 'runs-filter-state',
                label: `${TEXT}.STATE`,
                options: this.withAll(
                    `${TEXT}.ALL_STATES`,
                    this.toOptions(RUN_STATES[view], 'AGENT_OPS.RUNS.STATE').map(option => ({
                        ...option,
                        state: AgentRunListConverter.toAgentState(`${option.value}`)
                    }))
                )
            },
            {
                name: 'kind',
                testId: 'runs-filter-kind',
                label: `${TEXT}.KIND`,
                options: this.withAll(
                    `${TEXT}.ALL_KINDS`,
                    this.toOptions(Object.values(RunKind), 'AGENT_OPS.RUNS.KIND')
                )
            }
        ];
    });

    protected onChange(name: FilterField['name'], value: FilterOption['value']): void {
        this.filterChange.emit({ ...this.filter(), [name]: value });
    }

    protected onClear(): void {
        this.filterChange.emit(RunFilterConverter.withoutLimits(this.filter()));
    }

    private withAll(label: string, options: FilterOption[]): FilterOption[] {
        return [{ value: null, label: this.i18n.instant(label) }, ...options];
    }

    /** Sorts the options and adds the chosen one when it is missing, so it shows what limits the list. */
    private withUnknown(
        options: FilterOption[],
        id: number | null,
        unknownLabel: string
    ): FilterOption[] {
        const sorted = options.sort((a, b) => a.label.localeCompare(b.label));
        return id === null || sorted.some(option => option.value === id)
            ? sorted
            : [...sorted, { value: id, label: this.i18n.instant(unknownLabel, { id }) }];
    }

    private toOptions(values: string[], texts: string): FilterOption[] {
        return values.map(value => ({
            value,
            label: this.i18n.instant(`${texts}.${value.toUpperCase()}`)
        }));
    }
}
