import { AgentState } from 'src/app/agent/constants/agent-state.enum';
import { AgentRosterRow } from '../entity/agent-roster-row.entity';
import { AgentOfflineMessageConverter } from './agent-offline-message.converter';

const NOW = new Date(2026, 11, 29, 15, 0);

function row(idUserAgent: number, values: Partial<AgentRosterRow> = {}): AgentRosterRow {
    return {
        idUserAgent,
        name: 'Coder',
        avatarColor: '',
        avatarInitials: null,
        state: AgentState.Idle,
        offlineSince: null,
        isBusy: false,
        queueCount: 0,
        exceptions: [],
        mainExceptions: [],
        working: null,
        ...values
    };
}

function offline(idUserAgent: number, since: Date, name: string | null = 'Coder'): AgentRosterRow {
    return row(idUserAgent, {
        name,
        state: AgentState.Offline,
        offlineSince: since.toISOString()
    });
}

function toMessages(...rows: AgentRosterRow[]) {
    const translate = (key: string, params?: object) =>
        params ? `${key} ${JSON.stringify(params)}` : key;
    return AgentOfflineMessageConverter.toMessages(rows, translate, NOW);
}

describe('AgentOfflineMessageConverter', () => {
    it('makes one message for every offline agent', () => {
        const since = new Date(2026, 11, 29, 9, 12);

        expect(toMessages(offline(5, since), row(6), offline(7, since, 'Builder'))).toEqual([
            {
                id: `offline-5-${since.toISOString()}`,
                severity: 'danger',
                icon: 'plug-connected-x',
                title: 'AGENT_OPS.OFFLINE.TITLE {"agent":"Coder","since":"09:12"}',
                text: 'AGENT_OPS.OFFLINE.TEXT'
            },
            expect.objectContaining({
                id: `offline-7-${since.toISOString()}`,
                title: 'AGENT_OPS.OFFLINE.TITLE {"agent":"Builder","since":"09:12"}'
            })
        ]);
        expect(toMessages(row(6))).toEqual([]);
    });

    it('adds the date to an outage that did not start today', () => {
        const [message] = toMessages(offline(5, new Date(2026, 11, 28, 9, 12)));

        expect(message.title).toContain('"since":"Dec 28, 09:12"');
    });

    it('gives another outage of the same agent another id', () => {
        const [first] = toMessages(offline(5, new Date(2026, 11, 29, 9, 12)));
        const [second] = toMessages(offline(5, new Date(2026, 11, 29, 11, 0)));

        expect(first.id).not.toBe(second.id);
    });

    it('calls an agent it does not know by its number', () => {
        const [message] = toMessages(offline(5, NOW, null));

        expect(message.title).toContain('AGENT_OPS.UNKNOWN_AGENT {\\"id\\":5}');
    });
});
