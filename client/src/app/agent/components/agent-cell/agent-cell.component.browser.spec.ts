import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { AgentModule } from '../../agent.module';
import 'src/styles.scss';

@Component({
    standalone: false,
    template: `
        <div style="width: 160px">
            <app-agent-cell
                class="with-meta"
                [name]="name()"
                [color]="color()"
                [initials]="initials()"
            >
                {{ meta() }}
            </app-agent-cell>
            <app-agent-cell class="without-meta" name="Ada" />
        </div>
    `
})
class HostComponent {
    public readonly name = signal('Release Bot');
    public readonly color = signal('#112233');
    public readonly initials = signal<string | null>(null);
    public readonly meta = signal('claude-opus · RuRdesk');
}

describe('AgentCellComponent (browser)', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [AgentModule, RouterModule.forRoot([]), TranslateModule.forRoot()]
        }).compileComponents();
    });

    function render(change: (host: HostComponent) => void = () => undefined) {
        const fixture = TestBed.createComponent(HostComponent);
        change(fixture.componentInstance);
        fixture.detectChanges();
        const part = (selector: string) =>
            fixture.nativeElement.querySelector(selector) as HTMLElement;
        return {
            cell: part('.with-meta'),
            avatar: part('.with-meta .initials-avatar'),
            name: part('.with-meta .agent-cell__name'),
            meta: part('.with-meta .agent-cell__meta'),
            emptyMeta: part('.without-meta .agent-cell__meta')
        };
    }

    it('shows the initials of the name, the name and the meta line', () => {
        const { avatar, name, meta } = render();
        expect(avatar.textContent?.trim()).toBe('RB');
        expect(avatar.closest('[aria-hidden="true"]')).not.toBeNull();
        expect(name.textContent).toBe('Release Bot');
        expect(meta.textContent?.trim()).toBe('claude-opus · RuRdesk');
    });

    it('prefers the given initials', () => {
        const { avatar } = render(host => host.initials.set('RX'));
        expect(avatar.textContent?.trim()).toBe('RX');
    });

    it('has the avatar in the colour of the agent', () => {
        const { avatar } = render();
        expect(getComputedStyle(avatar).backgroundColor).toBe('rgb(17, 34, 51)');
    });

    it('shortens a long name and meta instead of growing over the column', () => {
        const { cell, name, meta } = render(host => {
            host.name.set('Release notes and changelog agent');
            host.meta.set('claude-opus-with-a-long-name · RuRdesk · 12 projects');
        });
        expect(cell.offsetWidth).toBeLessThanOrEqual(160);
        expect(cell.scrollWidth).toBeLessThanOrEqual(160);
        for (const line of [name, meta]) {
            expect(line.scrollWidth).toBeGreaterThan(line.clientWidth);
            expect(getComputedStyle(line).textOverflow).toBe('ellipsis');
        }
    });

    it('takes no space for a missing meta line', () => {
        expect(getComputedStyle(render().emptyMeta).display).toBe('none');
    });
});
