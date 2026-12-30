import {
    ChangeDetectionStrategy,
    Component,
    OnInit,
    computed,
    inject,
    signal
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, map, of } from 'rxjs';
import { AGENT_STATE_LABELS, AgentState } from 'src/app/agent/constants/agent-state.enum';
import { AgentWorkView } from 'src/app/agent/entity/agent-work.entity';
import { I18nService } from 'src/app/shared/i18n/i18n.service';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { AgentFleetStatus } from '../../constants/agent-fleet-status.enum';
import { AgentOfflineMessageConverter } from '../../converter/agent-offline-message.converter';
import { AgentRosterRow } from '../../entity/agent-roster-row.entity';
import { AgentRosterStore } from '../../store/agent-roster.store';

@Component({
    selector: 'app-agents',
    templateUrl: './agents.page.html',
    styleUrls: ['./agents.page.scss'],
    providers: [AgentRosterStore],
    standalone: false,
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class AgentsPage implements OnInit {
    protected readonly store = inject(AgentRosterStore);
    private readonly i18n = inject(I18nService);

    protected readonly isPhone = inject(UiViewportService).isPhone;

    protected readonly AgentFleetStatus = AgentFleetStatus;

    protected readonly isActivityOpen = signal(false);

    /** True once the translations are loaded, and also when they failed to load. */
    private readonly isTranslated = toSignal(
        this.i18n.get$('AGENT_OPS.OFFLINE.TEXT').pipe(
            map(() => true),
            catchError(() => of(true))
        ),
        { initialValue: false }
    );

    protected readonly offlineMessages = computed(() =>
        this.isTranslated()
            ? AgentOfflineMessageConverter.toMessages(
                  this.store.rows(),
                  (key, params) => this.i18n.instant(key, params),
                  new Date()
              )
            : []
    );

    /** Agents whose failed and waiting tasks are all shown. */
    private readonly idsExpanded = signal<ReadonlySet<number>>(new Set());

    public ngOnInit(): void {
        this.store.load();
    }

    protected filterLabel(state: AgentState | null): string {
        return state === null ? 'AGENT_OPS.FILTER.ALL' : AGENT_STATE_LABELS[state];
    }

    protected isExpanded(row: AgentRosterRow): boolean {
        return this.idsExpanded().has(row.idUserAgent);
    }

    protected shownExceptions(row: AgentRosterRow): AgentWorkView[] {
        return this.isExpanded(row) ? row.exceptions : row.mainExceptions;
    }

    protected hasWork(row: AgentRosterRow): boolean {
        return row.exceptions.length > 0 || row.working !== null;
    }

    protected onToggle(row: AgentRosterRow): void {
        const ids = new Set(this.idsExpanded());
        if (!ids.delete(row.idUserAgent)) {
            ids.add(row.idUserAgent);
        }
        this.idsExpanded.set(ids);
    }
}
