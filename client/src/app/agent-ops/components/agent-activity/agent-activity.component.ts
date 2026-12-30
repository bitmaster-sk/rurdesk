import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    OnInit,
    afterRenderEffect,
    computed,
    effect,
    inject,
    untracked,
    viewChild
} from '@angular/core';
import { ProjectContextStore } from 'src/app/home/store/project-context.store';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { AgentActivityStatus } from '../../constants/agent-activity-status.enum';
import { AgentActivityConverter } from '../../converter/agent-activity.converter';
import { AgentActivityStore } from '../../store/agent-activity.store';
import { AgentRosterStore } from '../../store/agent-roster.store';

@Component({
    selector: 'app-agent-activity',
    templateUrl: './agent-activity.component.html',
    styleUrls: ['./agent-activity.component.scss'],
    providers: [AgentActivityStore],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgentActivityComponent implements OnInit {
    protected readonly store = inject(AgentActivityStore);
    private readonly roster = inject(AgentRosterStore);
    private readonly projectContext = inject(ProjectContextStore);
    private readonly i18n = inject(I18nService);

    protected readonly AgentActivityStatus = AgentActivityStatus;

    protected readonly rows = computed(() =>
        AgentActivityConverter.toRows(
            this.store.items(),
            this.roster.knownUsers(),
            this.projectContext.projects(),
            (key, params) => this.i18n.instant(key, params),
            new Date()
        )
    );

    protected readonly agents = computed(() => {
        const agents = this.roster.rows().map(row => ({
            id: row.idUserAgent,
            name: row.name ?? this.unknownAgent(row.idUserAgent),
            avatarColor: row.avatarColor,
            avatarInitials: row.avatarInitials
        }));
        // The filtered agent may leave the roster.
        const filter = this.store.filter();
        if (filter !== null && !agents.some(agent => agent.id === filter)) {
            const user = this.roster.knownUsers().find(({ idUser }) => idUser === filter);
            agents.push({
                id: filter,
                name: user?.name ?? this.unknownAgent(filter),
                avatarColor: user?.colorAvatarBg ?? '',
                avatarInitials: user?.avatarInitials ?? null
            });
        }
        return [
            { id: null, name: this.i18n.instant('AGENT_OPS.ACTIVITY.ALL_AGENTS') },
            ...agents.sort((a, b) => a.name.localeCompare(b.name))
        ];
    });

    private readonly list = viewChild<ElementRef<HTMLElement>>('list');
    /** The first row in view and its position in the list. */
    private anchor: { row: HTMLElement; top: number } | null = null;

    public constructor() {
        effect(() => {
            const ids = this.store
                .items()
                .flatMap(({ idUserAgent, idUser }) =>
                    idUser === null ? [idUserAgent] : [idUserAgent, idUser]
                );
            untracked(() => this.roster.loadNames(ids));
        });
        afterRenderEffect(() => {
            this.rows();
            this.keepPosition();
        });
    }

    public ngOnInit(): void {
        this.store.load();
    }

    protected onScroll(): void {
        const list = this.list()?.nativeElement;
        const row = Array.from(list?.querySelectorAll<HTMLElement>('.activity__row') ?? []).find(
            item => item.offsetTop + item.offsetHeight > list!.scrollTop
        );
        this.anchor = row ? { row, top: row.offsetTop } : null;
    }

    /** Rows added above the ones being read do not move them; at the top the new ones show. */
    private keepPosition(): void {
        const list = this.list()?.nativeElement;
        if (list && list.scrollTop > 0 && this.anchor?.row.isConnected) {
            list.scrollTop += this.anchor.row.offsetTop - this.anchor.top;
        }
        this.onScroll();
    }

    private unknownAgent(id: number): string {
        return this.i18n.instant('AGENT_OPS.UNKNOWN_AGENT', { id });
    }
}
