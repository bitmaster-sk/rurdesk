import { describe, expect, it } from 'vitest';
import { Fixtures } from 'src/testing/fixtures';
import { AgentPhase, PHASE_BADGE_SEVERITY, PHASE_LABELS } from '../model/agent-phase.enum';
import { AgentPhaseView } from './agent-phase-view';

describe('AgentPhaseView', () => {
    it.each(Object.values(AgentPhase))('reads %s as its own label and tone', phase => {
        const run = Fixtures.agentRun({ phase });

        expect(AgentPhaseView.labelKey(run)).toBe(PHASE_LABELS[phase]);
        expect(AgentPhaseView.severity(run)).toBe(PHASE_BADGE_SEVERITY[phase]);
    });

    it.each(Object.values(AgentPhase))('reads a parked run in %s as paused', phase => {
        const run = Fixtures.agentRun({ phase, isParked: true });

        expect(AgentPhaseView.labelKey(run)).toBe('AGENT.PHASE.PAUSED');
        expect(AgentPhaseView.severity(run)).toBe('warn');
        expect(AgentPhaseView.isLive(run)).toBe(false);
    });

    it.each(Object.values(AgentPhase))('takes %s for live only while the agent works', phase => {
        expect(AgentPhaseView.isLive(Fixtures.agentRun({ phase }))).toBe(
            phase === AgentPhase.InProgress
        );
    });

    it('reads a run waiting for its merge in a soft tone, not an inverted one', () => {
        expect(AgentPhaseView.severity(Fixtures.agentRun({ phase: AgentPhase.PrOpen }))).toBe(
            'primary'
        );
    });
});
