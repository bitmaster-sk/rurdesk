import { Component, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { page } from 'vitest/browser';
import { AclStore } from 'src/app/project/store/acl.store';
import { Fixtures } from 'src/testing/fixtures';
import { IssueToolbarService } from '../../issue-toolbar.service';
import { IssueCreateService } from '../../service/issue-create.service';
import { IssueSelectionStore } from '../../store/issue-selection.store';
import { IssueTableComponent } from './issue-table.component';
import { configureTableTestBed, makeIssue, TableMocks } from './table-testbed.helper';
// The sheet and the buttons are styled globally.
import 'src/styles.scss';

/** Stands in for the issue page: the phone toolbar of the table above the table itself. */
@Component({
    standalone: false,
    template: `
        <ng-container [ngTemplateOutlet]="toolbar.phoneToolbarTemplate()" />
        <div style="height: 600px"><app-issue-table /></div>
    `
})
class PageStub {
    protected readonly toolbar = inject(IssueToolbarService);
}

const states = [
    Fixtures.state({ idState: 1, final: false }),
    Fixtures.state({ idState: 2, final: false }),
    Fixtures.state({ idState: 3, final: true })
];

describe('IssueTableComponent on a phone', () => {
    let fixture: ComponentFixture<PageStub>;
    let mocks: TableMocks;
    let el: HTMLElement;

    const render = async (): Promise<void> => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };

    const query = <T extends HTMLElement>(selector: string): T | null =>
        el.querySelector<T>(selector);

    const sheet = (): HTMLElement | null => document.querySelector('.ui-sheet-pane');

    async function create(
        filter: object = {},
        rowCount = 3,
        before = (): void => {}
    ): Promise<void> {
        mocks = configureTableTestBed();
        before();
        TestBed.configureTestingModule({
            imports: [NgTemplateOutlet],
            declarations: [PageStub]
        });
        TestBed.overrideProvider(IssueToolbarService, { useValue: new IssueToolbarService() });
        mocks.issueFilterStoreMock.actualFilter$ = of({
            idProject: 10,
            idsState: [1, 2],
            stateUnset: true,
            orderColumn: 'idIssue',
            orderDirection: 'desc',
            ...filter
        });
        mocks.stateStoreMock.statesByProject$.mockReturnValue(of(states));
        await TestBed.compileComponents();
        fixture = TestBed.createComponent(PageStub);
        el = fixture.nativeElement;
        mocks.issueTableServiceMock.hasLoaded.set(true);
        mocks.issueTableServiceMock.rows.set(
            Array.from({ length: rowCount }, (_, index) => ({
                issue: makeIssue({ idIssuePublic: index + 1 }),
                relations: []
            }))
        );
        await render();
    }

    beforeEach(async () => {
        localStorage.clear();
        await page.viewport(390, 844);
    });

    afterEach(async () => {
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
        document.querySelector('style[data-test="phone-list-height"]')?.remove();
        await page.viewport(1280, 800);
    });

    it('shows the tasks as a list instead of the table', async () => {
        await create();

        expect(query('app-issue-phone-list')).not.toBeNull();
        expect(query('table')).toBeNull();
        expect(el.querySelectorAll('[data-testid="issue-phone-row"]').length).toBe(3);
    });

    it('puts views, filter, sort and selection in one toolbar without scrolling sideways', async () => {
        await create();
        const toolbar = query('.phone-toolbar')!;

        expect(toolbar.querySelector('app-saved-view-menu')).not.toBeNull();
        expect(toolbar.querySelector('[data-testid="phone-filter"]')).not.toBeNull();
        expect(toolbar.querySelector('[data-testid="phone-sort"]')).not.toBeNull();
        expect(toolbar.querySelector('[data-testid="phone-select"]')).not.toBeNull();
        expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth);
        toolbar.querySelectorAll<HTMLElement>('.ui-button--icon-only').forEach(button => {
            const touch = getComputedStyle(button, '::after');
            expect(
                button.getBoundingClientRect().height + 2 * -parseFloat(touch.top)
            ).toBeGreaterThanOrEqual(44);
            expect(button.getAttribute('aria-label')).toBeTruthy();
        });
    });

    it('opens the new-task dialog from the toolbar', async () => {
        await create({}, 3, () =>
            TestBed.overrideProvider(AclStore, { useValue: { canCreateIssue: () => true } })
        );
        const open = vi.spyOn(TestBed.inject(IssueCreateService), 'open').mockReturnValue();

        query<HTMLElement>('[data-testid="phone-add"]')!.click();

        expect(open).toHaveBeenCalledWith({ idProject: 10 });
    });

    it('counts no active filter while only closed tasks are hidden', async () => {
        await create();

        expect(query('.phone-toolbar__count')).toBeNull();
    });

    it('shows how many filter conditions are active', async () => {
        await create({ idsSeverity: [4], title: 'login' });

        expect(query('.phone-toolbar__count')!.textContent.trim()).toBe('2');
    });

    it('opens the filter as a sheet with one field per row', async () => {
        await create();

        query<HTMLElement>('[data-testid="phone-filter"]')!.click();
        await render();

        expect(sheet()!.querySelector('app-filter')).not.toBeNull();
        expect(query('.issue-filter app-filter')).toBeNull();
    });

    it('resets the filter to the default from the sheet', async () => {
        await create({ idsSeverity: [4] });
        query<HTMLElement>('[data-testid="phone-filter"]')!.click();
        await render();

        sheet()!.querySelector<HTMLElement>('[data-testid="phone-filter-reset"]')!.click();
        await render();

        expect(mocks.listStateMock.forgetFilter).toHaveBeenCalled();
        expect(mocks.issueFilterStoreMock.setInitialFilter).toHaveBeenLastCalledWith(
            expect.objectContaining({ idsState: [1, 2], stateUnset: true, idsSeverity: [] })
        );
    });

    it('sorts from a sheet', async () => {
        await create();
        query<HTMLElement>('[data-testid="phone-sort"]')!.click();
        await render();

        sheet()!.querySelector<HTMLElement>('[data-column="title"]')!.click();

        expect(mocks.issueFilterStoreMock.setOrder).toHaveBeenCalledWith({
            orderColumn: 'title',
            orderDirection: 'desc'
        });
    });

    it('selects tasks by tapping them in selection mode', async () => {
        await create();

        query<HTMLElement>('[data-testid="phone-select"]')!.click();
        await render();
        el.querySelectorAll<HTMLElement>('.phone-row__link')[1].click();
        await render();

        expect(query('[data-testid="phone-select-bar"]')!.textContent).toContain(
            'ISSUE.PHONE.SELECTED'
        );
        const selection = fixture.debugElement
            .query(node => node.componentInstance instanceof IssueTableComponent)
            .injector.get(IssueSelectionStore);
        expect(selection.selected().map(issue => issue.idIssuePublic)).toEqual([2]);
    });

    it('leaves selection mode and clears the selection from the close button', async () => {
        await create();
        query<HTMLElement>('[data-testid="phone-select"]')!.click();
        await render();
        el.querySelectorAll<HTMLElement>('.phone-row__link')[0].click();
        await render();

        query<HTMLElement>('[data-testid="phone-select-bar"] button')!.click();
        await render();

        expect(query('[data-testid="phone-select-bar"]')).toBeNull();
        expect(el.querySelectorAll('.phone-row--selected').length).toBe(0);
    });

    it('keeps the selection when the screen turns wider than a phone', async () => {
        await create();
        query<HTMLElement>('[data-testid="phone-select"]')!.click();
        await render();
        el.querySelectorAll<HTMLElement>('.phone-row__link')[2].click();
        await render();

        await page.viewport(1280, 800);
        await vi.waitFor(async () => {
            await render();
            expect(query('table')).not.toBeNull();
        });

        expect(query('tr[data-flip-id="3"]')!.classList).toContain('row--selected');
    });

    it('switches select all to deselect all once every task is selected', async () => {
        await create();
        query<HTMLElement>('[data-testid="phone-select"]')!.click();
        await render();
        const selectAll = (): HTMLElement =>
            query<HTMLElement>('[data-testid="phone-select-all"]')!;

        selectAll().click();
        await render();

        expect(el.querySelectorAll('.phone-row--selected').length).toBe(3);
        expect(selectAll().textContent).toContain('ISSUE.PHONE.DESELECT_ALL');

        selectAll().click();
        await render();

        expect(el.querySelectorAll('.phone-row--selected').length).toBe(0);
        expect(selectAll().textContent).toContain('ISSUE.PHONE.SELECT_ALL');
    });

    const limitListHeight = (): void => {
        const style = document.createElement('style');
        style.dataset['test'] = 'phone-list-height';
        style.textContent = '.phone-list { height: 200px; }';
        document.head.append(style);
    };

    it('reports how far the list is scrolled so the position can be kept on leaving', async () => {
        limitListHeight();
        await create({}, 40);
        query<HTMLElement>('.phone-list')!.scrollTop = 300;

        const readPosition = mocks.listStateMock.registerPosition.mock.calls[0][0];

        expect(readPosition()).toEqual(
            expect.objectContaining({ loadedCount: 40, scrollTop: 300 })
        );
    });

    it('scrolls the list back to where it was on return', async () => {
        limitListHeight();
        await create({}, 40, () =>
            mocks.listStateMock.restorePosition.mockReturnValue({
                loadedCount: 40,
                scrollTop: 300,
                scrollLeft: 0
            })
        );

        await vi.waitFor(async () => {
            await render();
            expect(query<HTMLElement>('.phone-list')!.scrollTop).toBe(300);
        });
    });
});
