import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { dragSheet, releaseSheet, sheetPane } from 'src/testing/sheet';
import { UiModule } from '../../ui.module';
// The handle and the pane are styled globally.
import 'src/styles.scss';

@Component({
    standalone: false,
    template: `
        <div class="ui-sheet-pane">
            @if (hasGrab()) {
                <ui-sheet-grab (dismissed)="dismissed = dismissed + 1" />
            }
        </div>
    `
})
class HostComponent {
    public readonly hasGrab = signal(true);
    public dismissed = 0;
}

describe('UiSheetGrabComponent', () => {
    let fixture: ComponentFixture<HostComponent>;
    let host: HostComponent;

    beforeEach(async () => {
        await page.viewport(390, 844);
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [UiModule]
        }).compileComponents();
        fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        host = fixture.componentInstance;
    });

    afterEach(() => page.viewport(1280, 800));

    const isShown = (): boolean =>
        document.querySelector<HTMLElement>('.ui-sheet-grab')!.offsetParent !== null;

    it('moves the sheet with the finger and dismisses it past 80px', () => {
        dragSheet(100);
        expect(sheetPane()!.style.transform).toBe('translateY(100px)');
        expect(host.dismissed).toBe(0);

        releaseSheet();

        expect(host.dismissed).toBe(1);
    });

    it.each([40, 80])('puts the sheet back after %i px', distance => {
        dragSheet(distance);
        releaseSheet();

        expect(host.dismissed).toBe(0);
        expect(sheetPane()!.style.transform).toBe('');
    });

    it('does not lift the sheet above its place', () => {
        dragSheet(-60);

        expect(sheetPane()!.style.transform).toBe('translateY(0px)');
        releaseSheet();
    });

    it('puts the sheet back when the system takes the gesture over', () => {
        dragSheet(200);
        releaseSheet('pointercancel');

        expect(host.dismissed).toBe(0);
        expect(sheetPane()!.style.transform).toBe('');
    });

    it('puts the sheet back when the handle goes away in the middle of a drag', () => {
        dragSheet(200);

        host.hasGrab.set(false);
        fixture.detectChanges();

        expect(host.dismissed).toBe(0);
        expect(sheetPane()!.style.transform).toBe('');
        expect(sheetPane()!.style.transition).toBe('');
    });

    it('shows on a phone only', async () => {
        expect(isShown()).toBe(true);

        await page.viewport(769, 844);

        expect(isShown()).toBe(false);
    });
});
