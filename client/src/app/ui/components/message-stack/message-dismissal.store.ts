import { Injectable, signal } from '@angular/core';
import { format } from 'date-fns';

const STORAGE_KEY = 'uiMessagesDismissed';

/** Message id to the day it was dismissed on, for every stack. */
type Dismissals = ReadonlyMap<string, ReadonlyMap<string, string>>;

/** Remembers in the browser which messages of a `ui-message-stack` are dismissed for the rest of the day. */
@Injectable({ providedIn: 'root' })
export class MessageDismissalStore {
    private readonly dismissals = signal<Dismissals>(MessageDismissalStore.read() ?? new Map());
    /** Set once a write fails; what the browser holds is out of date from then on. */
    private isMemoryOnly = false;

    public isDismissed(stack: string, id: string): boolean {
        return this.dismissals().get(stack)?.get(id) === MessageDismissalStore.today();
    }

    public dismiss(stack: string, id: string): void {
        this.update(stack, messages => messages.set(id, MessageDismissalStore.today()));
    }

    public restore(stack: string, id: string): void {
        this.update(stack, messages => messages.delete(id));
    }

    private update(stack: string, change: (messages: Map<string, string>) => void): void {
        // Another tab may have saved its own dismissals since the last read.
        const saved = this.isMemoryOnly ? null : MessageDismissalStore.read();
        const next = MessageDismissalStore.ofToday(saved ?? this.dismissals());
        const messages = new Map(next.get(stack));
        change(messages);
        next.set(stack, messages);
        this.dismissals.set(next);
        this.write(next);
    }

    private write(dismissals: Dismissals): void {
        const plain = Object.fromEntries(
            [...dismissals].map(([stack, messages]) => [stack, Object.fromEntries(messages)])
        );
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(plain));
        } catch {
            this.isMemoryOnly = true;
        }
    }

    /** `null` when the browser refuses the storage; an unusable value reads as empty. */
    private static read(): Dismissals | null {
        let raw: string | null;
        try {
            raw = localStorage.getItem(STORAGE_KEY);
        } catch {
            return null;
        }
        try {
            const stacks = Object.entries((JSON.parse(raw ?? '{}') ?? {}) as object);
            return new Map(
                stacks.map(([stack, messages]) => [
                    stack,
                    new Map(Object.entries((messages ?? {}) as Record<string, string>))
                ])
            );
        } catch {
            return new Map();
        }
    }

    private static ofToday(dismissals: Dismissals): Map<string, ReadonlyMap<string, string>> {
        const today = MessageDismissalStore.today();
        return new Map(
            [...dismissals].map(([stack, messages]) => [
                stack,
                new Map([...messages].filter(([, day]) => day === today))
            ])
        );
    }

    private static today(): string {
        return format(new Date(), 'yyyy-MM-dd');
    }
}
