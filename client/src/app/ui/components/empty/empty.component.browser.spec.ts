import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UiModule } from '../../ui.module';
import 'src/styles.scss';

@Component({
    standalone: false,
    template: `
        <ui-empty icon="search" title="No agents yet">
            Add the first one.
            <button uiEmptyAction type="button">Add agent</button>
        </ui-empty>
        <ui-empty icon="search">Nothing here</ui-empty>
        <ui-empty icon="search" title="Only a title" />
    `
})
class HostComponent {}

describe('UiEmptyComponent (browser)', () => {
    let all: HTMLElement[];

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [HostComponent],
            imports: [UiModule]
        }).compileComponents();
        const fixture = TestBed.createComponent(HostComponent);
        fixture.detectChanges();
        all = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('ui-empty')];
    });

    it('shows the icon, title, text and action', () => {
        const [full] = all;
        expect(full.querySelector('tabler-icon svg')).not.toBeNull();
        expect(full.querySelector('tabler-icon')?.getAttribute('aria-hidden')).toBe('true');
        expect(full.querySelector('.ui-empty__title')?.textContent).toBe('No agents yet');
        expect(full.querySelector('.ui-empty__text')?.textContent?.trim()).toBe(
            'Add the first one.'
        );
        expect(full.querySelector(':scope > button')?.textContent).toBe('Add agent');
    });

    it('leaves out the title when there is none', () => {
        expect(all[1].querySelector('.ui-empty__title')).toBeNull();
        expect(all[1].textContent?.trim()).toBe('Nothing here');
    });

    it('takes no space for a missing text', () => {
        const text = all[2].querySelector('.ui-empty__text') as HTMLElement;
        expect(getComputedStyle(text).display).toBe('none');
    });

    it('does not leave the title as a native browser tooltip', () => {
        expect(all[0].hasAttribute('title')).toBe(false);
    });
});
