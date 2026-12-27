import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UiModule } from '../../ui.module';
import 'src/styles.scss';

@Component({
    standalone: false,
    template: `
        <div style="width: 300px">
            <ui-meter [value]="value()" [label]="label()" [isBlock]="isBlock()" />
        </div>
    `
})
class HostComponent {
    public readonly value = signal(0);
    public readonly label = signal<string | undefined>(undefined);
    public readonly isBlock = signal(false);
}

describe('UiMeterComponent (browser)', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [UiModule]
        }).compileComponents();
    });

    function render(value: number, label?: string, isBlock = false): HTMLElement {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.value.set(value);
        fixture.componentInstance.label.set(label);
        fixture.componentInstance.isBlock.set(isBlock);
        fixture.detectChanges();
        return fixture.nativeElement.querySelector('ui-meter') as HTMLElement;
    }

    function filled(meter: HTMLElement): number {
        const bar = meter.querySelector('.ui-meter__bar') as HTMLElement;
        return Math.round((bar.offsetWidth / meter.clientWidth) * 100);
    }

    it.each([
        [-5, 0],
        [40, 40],
        [130, 100]
    ])('fills the track for %s percent to %s percent', (value, width) => {
        expect(Math.abs(filled(render(value)) - width)).toBeLessThanOrEqual(1);
    });

    it.each([
        [79.6, false, false],
        [80, true, false],
        [99.9, true, false],
        [100, false, true],
        [130, false, true]
    ])('marks %s percent as warn: %s, bad: %s', (value, isWarn, isBad) => {
        const meter = render(value);
        expect(meter.classList.contains('ui-meter--warn')).toBe(isWarn);
        expect(meter.classList.contains('ui-meter--bad')).toBe(isBad);
    });

    it('takes the whole width as a block', () => {
        expect(render(40).offsetWidth).toBeLessThan(300);
        expect(render(40, undefined, true).offsetWidth).toBe(300);
    });

    it.each([
        [-5, '0', '-5%'],
        [40, '40', '40%'],
        [130, '100', '130%']
    ])('describes %s percent to a screen reader', (value, now, text) => {
        const meter = render(value, 'Budget');
        expect(meter.getAttribute('role')).toBe('meter');
        expect(meter.getAttribute('aria-label')).toBe('Budget');
        expect(meter.getAttribute('aria-valuemin')).toBe('0');
        expect(meter.getAttribute('aria-valuemax')).toBe('100');
        expect(meter.getAttribute('aria-valuenow')).toBe(now);
        expect(meter.getAttribute('aria-valuetext')).toBe(text);
        expect(meter.hasAttribute('aria-hidden')).toBe(false);
    });

    it('is hidden from a screen reader without a label', () => {
        const meter = render(40);
        expect(meter.getAttribute('aria-hidden')).toBe('true');
        expect(meter.hasAttribute('role')).toBe(false);
        expect(meter.hasAttribute('aria-valuenow')).toBe(false);
    });
});
