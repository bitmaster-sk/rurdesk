import { Injectable, signal } from '@angular/core';

const TICK_MS = 1000;

/** One shared second timer for every running time on screen. */
@Injectable({ providedIn: 'root' })
export class AgentClock {
    private readonly current = signal(Date.now());
    private readonly watchers = new Set<symbol>();
    private timer: ReturnType<typeof setInterval> | null = null;

    /** Moves only while somebody watches. */
    public readonly now = this.current.asReadonly();

    /** Keeps the clock running until the returned function is called. */
    public watch(): () => void {
        const watcher = Symbol();
        this.watchers.add(watcher);
        if (this.timer === null) {
            this.current.set(Date.now());
            this.timer = setInterval(() => this.current.set(Date.now()), TICK_MS);
        }
        return () => this.release(watcher);
    }

    private release(watcher: symbol): void {
        this.watchers.delete(watcher);
        if (this.watchers.size === 0 && this.timer !== null) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }
}
