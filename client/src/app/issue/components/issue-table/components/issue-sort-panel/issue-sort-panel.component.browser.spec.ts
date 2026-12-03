import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { UiTableSortEvent } from 'src/app/ui/components/table/table-sort.directive';
import { TablerIconStub } from 'src/testing/stubs';
import { IssueSortPanelComponent } from './issue-sort-panel.component';

describe('IssueSortPanelComponent', () => {
    let el: HTMLElement;
    let emitted: UiTableSortEvent[];
    let set: (field: string, order: 1 | -1) => void;

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), TablerIconStub],
            declarations: [IssueSortPanelComponent]
        });
        const fixture = TestBed.createComponent(IssueSortPanelComponent);
        emitted = [];
        fixture.componentInstance.sortChange.subscribe(event => emitted.push(event));
        set = (field, order) => {
            fixture.componentRef.setInput('sortField', field);
            fixture.componentRef.setInput('sortOrder', order);
            fixture.detectChanges();
        };
        el = fixture.nativeElement;
        set('updateAt', -1);
    });

    const button = (selector: string): HTMLButtonElement =>
        el.querySelector<HTMLButtonElement>(selector)!;

    it('marks the current field and direction', () => {
        expect(button('[data-column="updateAt"]').getAttribute('aria-checked')).toBe('true');
        expect(button('[data-column="title"]').getAttribute('aria-checked')).toBe('false');
        expect(button('[data-testid="sort-desc"]').getAttribute('aria-pressed')).toBe('true');
    });

    it('names the directions after what the field holds', () => {
        expect(button('[data-testid="sort-desc"]').textContent).toContain(
            'ISSUE.SORT.NEWEST_FIRST'
        );

        set('title', 1);

        expect(button('[data-testid="sort-asc"]').textContent).toContain('ISSUE.SORT.A_TO_Z');
    });

    it('keeps the direction when another field is picked', () => {
        button('[data-column="severity"]').click();

        expect(emitted).toEqual([{ sortField: 'severity', sortOrder: -1 }]);
    });

    it('keeps the field when the direction is picked', () => {
        button('[data-testid="sort-asc"]').click();

        expect(emitted).toEqual([{ sortField: 'updateAt', sortOrder: 1 }]);
    });
});
