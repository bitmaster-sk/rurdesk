import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UiModule } from '../../ui.module';
import { UiMessageSeverity } from './message.component';
// The message is styled globally.
import 'src/styles.scss';

@Component({
    standalone: false,
    template: `
        <ui-message [severity]="severity" [plain]="isPlain" [icon]="icon">
            <span class="body">Heads up</span>
        </ui-message>
    `
})
class HostComponent {
    public severity: UiMessageSeverity = 'info';
    public isPlain = false;
    public icon: string | undefined;
}

describe('UiMessageComponent (browser)', () => {
    function el(fixture: { nativeElement: HTMLElement }): HTMLElement {
        return fixture.nativeElement.querySelector('ui-message') as HTMLElement;
    }

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [UiModule]
        }).compileComponents();
    });

    function setup(severity?: UiMessageSeverity) {
        const fixture = TestBed.createComponent(HostComponent);
        if (severity) {
            fixture.componentInstance.severity = severity;
        }
        fixture.detectChanges();
        return fixture;
    }

    it('projects its content', () => {
        const fixture = setup();
        expect(el(fixture).querySelector('.body')?.textContent).toBe('Heads up');
    });

    it('renders a decorative severity icon', () => {
        const fixture = setup();
        const icon = el(fixture).querySelector('.ui-message__icon');
        expect(icon).not.toBeNull();
        expect(icon?.getAttribute('aria-hidden')).toBe('true');
    });

    it('defaults to info: status role + info class', () => {
        const fixture = setup();
        expect(el(fixture).getAttribute('role')).toBe('status');
        expect(el(fixture).classList).toContain('ui-message--info');
    });

    it('warn stays polite (status) with the warn class', () => {
        const fixture = setup('warn');
        expect(el(fixture).getAttribute('role')).toBe('status');
        expect(el(fixture).classList).toContain('ui-message--warn');
    });

    it('danger is assertive (alert)', () => {
        const fixture = setup('danger');
        expect(el(fixture).getAttribute('role')).toBe('alert');
        expect(el(fixture).classList).toContain('ui-message--danger');
    });

    it('success renders the success class', () => {
        const fixture = setup('success');
        expect(el(fixture).classList).toContain('ui-message--success');
        expect(el(fixture).getAttribute('role')).toBe('status');
    });

    it('plain leaves the box and the announcement to its container, keeps the icon colour', () => {
        const boxedColor = getComputedStyle(
            el(setup('danger')).querySelector('.ui-message__icon')!
        ).color;
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.severity = 'danger';
        fixture.componentInstance.isPlain = true;
        fixture.detectChanges();

        const style = getComputedStyle(el(fixture));
        expect(el(fixture).hasAttribute('role')).toBe(false);
        expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
        expect(style.padding).toBe('0px');
        const icon = getComputedStyle(el(fixture).querySelector('.ui-message__icon')!);
        expect(icon.color).toBe(boxedColor);
    });

    it('takes an icon in place of the one of the severity', () => {
        const fixture = TestBed.createComponent(HostComponent);
        fixture.componentInstance.icon = 'search';
        fixture.detectChanges();
        expect(
            el(fixture).querySelector('.icon-tabler-search, .tabler-icon-search')
        ).not.toBeNull();
    });
});
