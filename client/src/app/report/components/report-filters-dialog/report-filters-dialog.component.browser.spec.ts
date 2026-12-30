import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
    IconArrowDown,
    IconArrowUp,
    IconPlus,
    IconTrash,
    IconX,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { ReportFixture } from 'src/testing/report.fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportFilter } from '../../model/report.model';
import { ReportValueInputComponent } from '../report-value-input/report-value-input.component';
import { ReportFiltersDialogComponent } from './report-filters-dialog.component';
import 'src/styles.scss';
import 'src/tailwind.css';

const { definition } = ReportFixture.report();
const STATES: ReportFilter = { id: 's1', control: 'states', targets: { issue: 'state' } };

describe('ReportFiltersDialogComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), FormsModule, UiModule, TablerIconComponent],
            declarations: [ReportFiltersDialogComponent, ReportValueInputComponent],
            providers: [
                provideRouter([]),
                provideTablerIcons({ IconArrowDown, IconArrowUp, IconPlus, IconTrash, IconX })
            ]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
    });

    async function render(filters: ReportFilter[] = definition.filters) {
        const fixture = TestBed.createComponent(ReportFiltersDialogComponent);
        const applied: ReportFilter[][] = [];
        const onClosed = vi.fn();
        fixture.componentInstance.applied.subscribe(value => applied.push(value));
        fixture.componentInstance.closed.subscribe(onClosed);
        const inputs = {
            definition: { ...definition, filters },
            catalog: ReportFixture.catalog,
            options: { ...ReportFixture.options, states: [{ name: 'New' }] },
            haveOptionsFailed: false
        };
        for (const [name, value] of Object.entries(inputs)) {
            fixture.componentRef.setInput(name, value);
        }
        const settle = async () => {
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
        };
        await settle();
        const rows = () => [
            ...document.querySelectorAll<HTMLElement>('[data-testid="report-filter-row"]')
        ];
        const button = (id: string, root: ParentNode = document) =>
            root.querySelector<HTMLButtonElement>(`[data-testid="${id}"] button`)!;
        const click = async (id: string, row?: number) => {
            button(id, row === undefined ? document : rows()[row]).click();
            await settle();
        };
        const choose = async (id: string, label: string) => {
            document.getElementById(id)!.click();
            await settle();
            [...document.querySelectorAll<HTMLElement>('[role="option"]')]
                .find(option => option.textContent.trim() === label)!
                .click();
            await settle();
        };
        const add = async (label: string) => {
            await click('report-filter-add');
            [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
                .find(item => item.textContent.trim() === label)!
                .click();
            await settle();
        };
        const canApply = () => !button('report-filters-apply').disabled;
        return { rows, button, click, choose, add, applied, onClosed, canApply };
    }

    it('adds a filter with the usual fields and a default value', async () => {
        const { add, choose, click, applied } = await render([]);
        await add('Period');
        await add('People');
        await add('Status');
        await choose('report-filter-default-2', 'New');
        await click('report-filters-apply');
        expect(applied[0].map(({ id: _, ...filter }) => filter)).toEqual([
            { control: 'dateRange', targets: { issue: 'createdAt', track: 'startAt' } },
            { control: 'users', targets: { issue: 'assignee', track: 'user' } },
            { control: 'states', targets: { issue: 'state', track: 'state' }, default: ['New'] }
        ]);
        expect(new Set(applied[0].map(({ id }) => id)).size).toBe(3);
    });

    it('does not offer projects', async () => {
        const { click } = await render([]);
        await click('report-filter-add');
        const items = [...document.querySelectorAll('[role="menuitem"]')];
        expect(items.map(item => item.textContent.trim())).not.toContain('Project');
    });

    it('needs a field for at least one kind of data', async () => {
        const { choose, canApply, rows } = await render([STATES]);
        await choose('report-filter-issue-0', 'Not used');
        expect(canApply()).toBe(false);
        expect(rows()[0].textContent).toContain(en.REPORT.FILTER_FORM.NO_TARGET);
        await choose('report-filter-track-0', 'Status');
        expect(canApply()).toBe(true);
    });

    it('refuses a new filter with the name of another one', async () => {
        const { add, canApply, rows } = await render([STATES]);
        await add('Status');
        expect(canApply()).toBe(false);
        expect(rows()[1].textContent).toContain(en.REPORT.FILTER_FORM.DUPLICATE);
        expect(rows()[0].textContent).not.toContain(en.REPORT.FILTER_FORM.DUPLICATE);
    });

    it('lets a report with two same filters change elsewhere', async () => {
        const twins = [STATES, { ...STATES, id: 's2' }];
        const { choose, canApply, click, applied } = await render(twins);
        await choose('report-filter-default-0', 'New');
        expect(canApply()).toBe(true);
        await click('report-filters-apply');
        expect(applied[0]).toEqual([{ ...STATES, default: ['New'] }, twins[1]]);
    });

    it('takes at most eight filters', async () => {
        const eight = Array.from({ length: 8 }, (_, index) => ({ ...STATES, id: `s${index}` }));
        expect((await render(eight)).button('report-filter-add').disabled).toBe(true);
    });

    it('reorders and deletes', async () => {
        const { click, applied, button, rows } = await render();
        expect(button('report-filter-up', rows()[0]).disabled).toBe(true);
        expect(button('report-filter-down', rows()[1]).disabled).toBe(true);
        await click('report-filter-down', 0);
        await click('report-filters-apply');
        await click('report-filter-delete', 0);
        await click('report-filters-apply');
        expect(applied.map(filters => filters.map(({ id }) => id))).toEqual([
            ['people', 'period'],
            ['period']
        ]);
    });

    it('drops a default that has been emptied', async () => {
        const { choose, click, applied } = await render([{ ...STATES, default: ['New'] }]);
        await choose('report-filter-default-0', 'New');
        await click('report-filters-apply');
        expect(applied[0]).toEqual([STATES]);
    });

    it('changes nothing when it is cancelled', async () => {
        const { click, applied, onClosed } = await render();
        await click('report-filter-delete', 0);
        await click('report-filters-cancel');
        expect(applied).toEqual([]);
        expect(onClosed).toHaveBeenCalled();
    });
});
