import { format, isSameDay } from 'date-fns';
import { UiMessageStack } from 'src/app/ui/entity/ui-message-stack.entity';
import { AgentRosterRow } from '../entity/agent-roster-row.entity';

type Translate = (key: string, params?: Record<string, string | number>) => string;

export abstract class AgentOfflineMessageConverter {
    /** One message for every offline agent; another outage of the same agent has another id. */
    public static toMessages(
        rows: AgentRosterRow[],
        translate: Translate,
        now: Date
    ): UiMessageStack[] {
        return rows.flatMap(({ idUserAgent, name, offlineSince }) => {
            if (offlineSince === null) {
                return [];
            }
            const since = new Date(offlineSince);
            return {
                id: `offline-${idUserAgent}-${offlineSince}`,
                severity: 'danger',
                icon: 'plug-connected-x',
                title: translate('AGENT_OPS.OFFLINE.TITLE', {
                    agent: name ?? translate('AGENT_OPS.UNKNOWN_AGENT', { id: idUserAgent }),
                    since: format(since, isSameDay(since, now) ? 'HH:mm' : 'MMM d, HH:mm')
                }),
                text: translate('AGENT_OPS.OFFLINE.TEXT')
            };
        });
    }
}
