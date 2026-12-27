import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UiModule } from '../../ui.module';
import 'src/styles.scss';

const GREEN_700 = 'rgb(21, 128, 61)';
const SURFACE_400 = 'rgb(200, 184, 171)';

@Component({
    standalone: false,
    template: `
        <ui-calm>
            Nobody waits for you.
            <button type="button" (click)="clicks = clicks + 1">See all</button>
        </ui-calm>
        <ui-calm icon="search">Nothing found.</ui-calm>
    `
})
class HostComponent {
    public clicks = 0;
}

describe('UiCalmComponent (browser)', () => {
    async function setup() {
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [UiModule]
        }).compileComponents();
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        const all = [
            ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('ui-calm')
        ];
        return { host: fixture.componentInstance, all };
    }

    function icon(calm: HTMLElement): HTMLElement {
        return calm.querySelector('tabler-icon') as HTMLElement;
    }

    it('shows a green check and the text by default', async () => {
        const { all } = await setup();
        expect(all[0].textContent).toContain('Nobody waits for you.');
        expect(icon(all[0]).querySelector('svg')).not.toBeNull();
        expect(icon(all[0]).getAttribute('aria-hidden')).toBe('true');
        expect(getComputedStyle(icon(all[0])).color).toBe(GREEN_700);
    });

    it('is neutral with another icon', async () => {
        const { all } = await setup();
        expect(getComputedStyle(icon(all[1])).color).toBe(SURFACE_400);
    });

    it('keeps a control in the text clickable', async () => {
        const { host, all } = await setup();
        all[0].querySelector('button')?.click();
        expect(host.clicks).toBe(1);
    });
});
