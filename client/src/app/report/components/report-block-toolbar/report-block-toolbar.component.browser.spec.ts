import { DragDropModule } from '@angular/cdk/drag-drop';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
    IconArrowDown,
    IconArrowUp,
    IconCheck,
    IconDotsVertical,
    IconGripVertical,
    IconPencil,
    IconTrash,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { ReportFixture } from 'src/testing/report.fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReportBlockToolbarComponent } from './report-block-toolbar.component';
import 'src/styles.scss';

describe('ReportBlockToolbarComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), DragDropModule, UiModule, TablerIconComponent],
            declarations: [ReportBlockToolbarComponent],
            providers: [
                provideRouter([]),
                provideTablerIcons({
                    IconArrowDown,
                    IconArrowUp,
                    IconCheck,
                    IconDotsVertical,
                    IconGripVertical,
                    IconPencil,
                    IconTrash
                })
            ]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    afterEach(() => {
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
    });

    function render(over: Record<string, unknown> = {}) {
        const fixture = TestBed.createComponent(ReportBlockToolbarComponent);
        const events: unknown[] = [];
        const { componentInstance: component } = fixture;
        component.edited.subscribe(() => events.push('edit'));
        component.moved.subscribe(step => events.push({ step }));
        component.resized.subscribe(width => events.push({ width }));
        component.deleted.subscribe(() => events.push('delete'));
        const inputs = {
            name: 'Open tasks',
            width: 6,
            widths: ReportFixture.catalog.widths,
            isFirst: false,
            isLast: false,
            canDrag: true,
            isDisabled: false,
            ...over
        };
        for (const [name, value] of Object.entries(inputs)) {
            fixture.componentRef.setInput(name, value);
        }
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const button = (id: string) =>
            element.querySelector<HTMLButtonElement>(`[data-testid="${id}"] button`)!;
        const menu = () => {
            button('report-block-menu').click();
            fixture.detectChanges();
            return [
                ...document.querySelectorAll<HTMLButtonElement>(
                    '[role="menuitem"], [role="menuitemradio"]'
                )
            ];
        };
        const pick = (label: string) => {
            menu()
                .find(item => item.textContent.trim() === label)!
                .click();
            fixture.detectChanges();
        };
        return { element, events, button, menu, pick };
    }

    it('edits, moves, resizes and deletes the block', () => {
        const { events, button, pick } = render();
        button('report-block-edit').click();
        pick('Move earlier');
        pick('Move later');
        pick('Full width');
        pick('Delete');
        expect(events).toEqual(['edit', { step: -1 }, { step: 1 }, { width: 12 }, 'delete']);
    });

    it('offers the widths of the catalog and marks the current one', () => {
        const widths = render()
            .menu()
            .filter(item => item.getAttribute('role') === 'menuitemradio');
        expect(widths.map(item => item.textContent.trim())).toEqual([
            'Quarter width',
            'Third width',
            'Half width',
            'Two thirds width',
            'Full width'
        ]);
        expect(widths.findIndex(item => item.getAttribute('aria-checked') === 'true')).toBe(2);
    });

    it.each([
        ['first', { isFirst: true }, 'Move earlier'],
        ['last', { isLast: true }, 'Move later']
    ])('cannot move the %s block further', (_, over, label) => {
        const disabled = render(over)
            .menu()
            .filter(item => item.disabled);
        expect(disabled.map(item => item.textContent.trim())).toEqual([label]);
    });

    it('has no handle where blocks are not dragged', () => {
        expect(render().element.querySelector('.cdk-drag-handle')).not.toBeNull();
        expect(render({ canDrag: false }).element.querySelector('.cdk-drag-handle')).toBeNull();
    });

    it('puts no bubble over the handle that would stay behind after a drag', async () => {
        const handle = render().element.querySelector('.cdk-drag-handle')!;
        handle.dispatchEvent(new MouseEvent('mouseenter'));
        await new Promise(resolve => setTimeout(resolve, 250));
        expect(document.querySelector('ui-tooltip')).toBeNull();
    });

    it('is off while the report is being saved', () => {
        const { button, element } = render({ isDisabled: true });
        expect(button('report-block-edit').disabled).toBe(true);
        expect(button('report-block-menu').disabled).toBe(true);
        expect(element.querySelector('.cdk-drag-handle')).toBeNull();
    });
});
