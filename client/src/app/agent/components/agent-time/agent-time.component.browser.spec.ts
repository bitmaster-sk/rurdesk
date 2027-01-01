import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { AgentModule } from '../../agent.module';

const START = new Date('2026-12-27T10:00:00Z').getTime();

@Component({
    standalone: false,
    template: `
        @if (isShown()) {
            <app-agent-time [elapsedMs]="elapsedMs()" [runningSince]="runningSince()" />
        }
    `
})
class HostComponent {
    public readonly isShown = signal(true);
    public readonly elapsedMs = signal<number | null>(720_000);
    public readonly runningSince = signal<string | null>(null);
}

describe('AgentTimeComponent (browser)', () => {
    let fixture: ComponentFixture<HostComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [AgentModule, RouterModule.forRoot([]), TranslateModule.forRoot()]
        }).compileComponents();
        vi.useFakeTimers({ now: START });
        fixture = TestBed.createComponent(HostComponent);
    });

    afterEach(() => vi.useRealTimers());

    function text(): string {
        fixture.detectChanges();
        return fixture.nativeElement.textContent.trim();
    }

    it('adds the running stretch to the finished ones and ticks', () => {
        expect(text()).toBe('12m 00s');
        fixture.componentInstance.runningSince.set(new Date(START - 3000).toISOString());
        expect(text()).toBe('12m 03s');
        vi.advanceTimersByTime(2000);
        expect(text()).toBe('12m 05s');
    });

    it('counts only the running stretch when the finished ones are not known', () => {
        fixture.componentInstance.elapsedMs.set(null);
        expect(text()).toBe('');
        fixture.componentInstance.runningSince.set(new Date(START - 3000).toISOString());
        expect(text()).toBe('3s');
    });

    it('keeps the timer only while it runs and is on screen', () => {
        text();
        const idle = vi.getTimerCount();
        fixture.componentInstance.runningSince.set(new Date(START).toISOString());
        text();
        expect(vi.getTimerCount()).toBe(idle + 1);
        fixture.componentInstance.isShown.set(false);
        text();
        expect(vi.getTimerCount()).toBe(idle);
    });
});
