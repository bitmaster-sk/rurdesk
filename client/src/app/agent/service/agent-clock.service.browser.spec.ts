import { TestBed } from '@angular/core/testing';
import { AgentClock } from './agent-clock.service';

const START = new Date('2026-12-27T10:00:00Z').getTime();

describe('AgentClock (browser)', () => {
    let clock: AgentClock;

    beforeEach(() => {
        vi.useFakeTimers({ now: START });
        clock = TestBed.inject(AgentClock);
    });

    afterEach(() => vi.useRealTimers());

    it('ticks once a second while watched', () => {
        clock.watch();
        expect(clock.now()).toBe(START);
        vi.advanceTimersByTime(3000);
        expect(clock.now()).toBe(START + 3000);
    });

    it('shares one timer and stops it with the last watcher', () => {
        const first = clock.watch();
        const second = clock.watch();
        expect(vi.getTimerCount()).toBe(1);
        first();
        expect(vi.getTimerCount()).toBe(1);
        second();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('ignores a second release of the same watcher', () => {
        const first = clock.watch();
        clock.watch();
        first();
        first();
        expect(vi.getTimerCount()).toBe(1);
    });

    it('is up to date right after a pause', () => {
        clock.watch()();
        vi.setSystemTime(START + 60_000);
        clock.watch();
        expect(clock.now()).toBe(START + 60_000);
    });
});
