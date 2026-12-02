import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { DomPortal } from '@angular/cdk/portal';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { UiSheet } from './ui-sheet';
// The sheet is styled globally.
import 'src/styles.scss';

/** Stands in for the visual viewport, which only an on-screen keyboard shrinks. */
class FakeVisualViewport extends EventTarget {
    public height = 844;
    public offsetTop = 0;

    public showKeyboard(height: number): void {
        this.height = 844 - height;
        this.dispatchEvent(new Event('resize'));
    }

    public hideKeyboard(): void {
        this.height = 844;
        this.dispatchEvent(new Event('resize'));
    }
}

describe('UiSheet.followKeyboard', () => {
    let fake: FakeVisualViewport;
    let ref: OverlayRef;

    beforeEach(async () => {
        await page.viewport(390, 844);
        fake = new FakeVisualViewport();
        Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => fake });
        const overlay = TestBed.inject(Overlay);
        ref = overlay.create(UiSheet.config(overlay));
        const content = document.createElement('div');
        content.style.height = '200px';
        document.body.append(content);
        ref.attach(new DomPortal(content));
    });

    afterEach(async () => {
        ref.dispose();
        // Drops the own property, so the real one of the prototype shows again.
        delete (window as { visualViewport?: unknown }).visualViewport;
        await page.viewport(1280, 800);
    });

    const pane = (): DOMRect => ref.overlayElement.getBoundingClientRect();
    // The CDK applies a position after the next render.
    const settled = (check: () => void): Promise<void> => vi.waitFor(check);

    it('lifts the sheet above the keyboard and back down without it', async () => {
        const stop = UiSheet.followKeyboard(ref);
        await settled(() => expect(pane().bottom).toBe(844));

        fake.showKeyboard(300);
        await settled(() => expect(pane().bottom).toBe(544));
        expect(pane().height).toBeLessThanOrEqual(544 * 0.8);

        fake.hideKeyboard();
        await settled(() => expect(pane().bottom).toBe(844));
        stop();
    });

    it('stops following once told to', async () => {
        const stop = UiSheet.followKeyboard(ref);
        await settled(() => expect(pane().bottom).toBe(844));
        stop();

        fake.showKeyboard(300);
        await new Promise(resolve => setTimeout(resolve, 50));

        expect(pane().bottom).toBe(844);
    });
});
