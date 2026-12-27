import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MessageDismissalStore } from './message-dismissal.store';

const KEY = 'uiMessagesDismissed';

/** A fresh store reads the saved state like a reload of the app. */
function load(): MessageDismissalStore {
    TestBed.resetTestingModule();
    return TestBed.inject(MessageDismissalStore);
}

describe('MessageDismissalStore', () => {
    beforeEach(() => {
        localStorage.removeItem(KEY);
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2026, 5, 10, 15, 0));
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        localStorage.removeItem(KEY);
    });

    it('keeps a message dismissed for the rest of the day, also after a reload', () => {
        const store = load();
        expect(store.isDismissed('fleet', 'a')).toBe(false);

        store.dismiss('fleet', 'a');
        expect(store.isDismissed('fleet', 'a')).toBe(true);

        vi.setSystemTime(new Date(2026, 5, 10, 23, 59));
        expect(load().isDismissed('fleet', 'a')).toBe(true);
    });

    it('brings the message back the next day', () => {
        const store = load();
        store.dismiss('fleet', 'a');

        vi.setSystemTime(new Date(2026, 5, 11, 0, 0));

        expect(store.isDismissed('fleet', 'a')).toBe(false);
        expect(load().isDismissed('fleet', 'a')).toBe(false);
    });

    it('restores only the given message', () => {
        const store = load();
        store.dismiss('fleet', 'a');
        store.dismiss('fleet', 'b');

        store.restore('fleet', 'a');

        expect(store.isDismissed('fleet', 'a')).toBe(false);
        expect(load().isDismissed('fleet', 'a')).toBe(false);
        expect(load().isDismissed('fleet', 'b')).toBe(true);
    });

    it('keeps the stacks apart', () => {
        const store = load();
        store.dismiss('fleet', 'a');

        expect(store.isDismissed('runs', 'a')).toBe(false);
    });

    it.each(['constructor', '__proto__'])('treats "%s" as an ordinary id', id => {
        const store = load();
        expect(store.isDismissed('fleet', id)).toBe(false);

        store.dismiss('fleet', id);

        expect(store.isDismissed('fleet', id)).toBe(true);
        expect(load().isDismissed('fleet', id)).toBe(true);
    });

    it('forgets the messages of the past days when it saves', () => {
        load().dismiss('fleet', 'old');
        vi.setSystemTime(new Date(2026, 5, 11, 9, 0));

        load().dismiss('fleet', 'new');

        const saved = localStorage.getItem(KEY);
        expect(saved).toContain('new');
        expect(saved).not.toContain('old');
    });

    it('keeps what another tab dismissed in the meantime', () => {
        const store = load();
        load().dismiss('fleet', 'other-tab');

        store.dismiss('fleet', 'a');

        expect(load().isDismissed('fleet', 'other-tab')).toBe(true);
        expect(load().isDismissed('fleet', 'a')).toBe(true);
    });

    it.each(['{broken', 'null', '[]', '{"fleet":null}', '{"fleet":{"a":5}}'])(
        'starts empty from the unusable value %s',
        saved => {
            localStorage.setItem(KEY, saved);
            const store = load();
            expect(store.isDismissed('fleet', 'a')).toBe(false);

            store.dismiss('fleet', 'a');

            expect(load().isDismissed('fleet', 'a')).toBe(true);
        }
    );

    it.each(['getItem', 'setItem'] as const)(
        'still dismisses for this visit when the browser refuses %s',
        method => {
            vi.spyOn(Storage.prototype, method).mockImplementation(() => {
                throw new Error('denied');
            });
            const store = load();

            store.dismiss('fleet', 'a');
            store.dismiss('fleet', 'b');

            expect(store.isDismissed('fleet', 'a')).toBe(true);
            expect(store.isDismissed('fleet', 'b')).toBe(true);
        }
    );
});
