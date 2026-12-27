import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { AgentModule } from '../../agent.module';
import 'src/styles.scss';

const AMBER_700 = 'rgb(180, 83, 9)';
const RED_700 = 'rgb(185, 28, 28)';

@Component({
    standalone: false,
    template: `
        <div style="color: rgb(1, 2, 3)">
            <app-agent-budget [spent]="spent()" [cap]="cap()" [isAlways]="isAlways()" />
        </div>
    `
})
class HostComponent {
    public readonly spent = signal<number | null>(null);
    public readonly cap = signal<number | null>(null);
    public readonly isAlways = signal(false);
}

describe('AgentBudgetComponent (browser)', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [AgentModule, RouterModule.forRoot([]), TranslateModule.forRoot()]
        }).compileComponents();
    });

    function render(spent: number | null, cap: number | null, isAlways = false) {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.spent.set(spent);
        fixture.componentInstance.cap.set(cap);
        fixture.componentInstance.isAlways.set(isAlways);
        fixture.detectChanges();
        const budget = fixture.nativeElement.querySelector('app-agent-budget') as HTMLElement;
        return {
            budget,
            meter: budget.querySelector('ui-meter'),
            amount: budget.querySelector('.agent-budget__amount') as HTMLElement
        };
    }

    it('takes no space when there is nothing to show', () => {
        const { budget } = render(1, 5);
        expect(budget.textContent).toBe('');
        expect(getComputedStyle(budget).display).toBe('none');
    });

    it('shows the meter and a plain amount below 80 %', () => {
        const { meter, amount } = render(1.24, 5, true);
        expect(meter?.getAttribute('aria-hidden')).toBe('true');
        expect(amount.textContent?.trim()).toBe('$1.24 / $5.00');
        expect(getComputedStyle(amount).color).toBe('rgb(1, 2, 3)');
        expect(getComputedStyle(amount).fontWeight).toBe('400');
    });

    it.each([
        ['amber', 4, AMBER_700],
        ['red', 5, RED_700]
    ])('shows a bold %s amount for %s of 5', (_, spent, color) => {
        const { amount } = render(spent, 5);
        expect(getComputedStyle(amount).color).toBe(color);
        expect(getComputedStyle(amount).fontWeight).toBe('700');
    });

    it('shows no meter without a cap', () => {
        const { meter, amount } = render(1.24, null, true);
        expect(meter).toBeNull();
        expect(amount.textContent?.trim()).toBe('$1.24');
    });
});
