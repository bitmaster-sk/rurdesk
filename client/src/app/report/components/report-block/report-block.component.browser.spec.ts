import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { IconAlertCircle, TablerIconComponent, provideTablerIcons } from '@tabler/icons-angular';
import { BaseChartDirective } from 'ng2-charts';
import 'src/app/app.chart';
import { ChartComponent } from 'src/app/shared/components/chart/chart.component';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { applyPrintStyles } from 'src/testing/media';
import { beforeEach, describe, expect, it } from 'vitest';
import { ReportBlockBody, ReportBlockView } from '../../entity/report-block-view.entity';
import { ReportBlockComponent } from './report-block.component';
import 'src/styles.scss';
import 'src/tailwind.css';

describe('ReportBlockComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), UiModule, BaseChartDirective, TablerIconComponent],
            declarations: [ReportBlockComponent, ChartComponent],
            providers: [provideTablerIcons({ IconAlertCircle })]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    function render(body: ReportBlockBody, over: Partial<ReportBlockView> = {}): HTMLElement {
        const fixture = TestBed.createComponent(ReportBlockComponent);
        const view = { id: 'b', title: 'Open tasks', width: 6, notes: [], body, ...over };
        fixture.componentRef.setInput('view', view);
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it('shows a number', () => {
        const element = render({ kind: 'number', text: '0' });
        expect(element.querySelector('h2')!.textContent.trim()).toBe('Open tasks');
        expect(element.querySelector('[data-testid="report-number"]')!.textContent.trim()).toBe(
            '0'
        );
    });

    it('tells data on their way from data that never came', () => {
        expect(render({ kind: 'loading' }).querySelector('ui-loader')).not.toBeNull();
        expect(render({ kind: 'empty', text: 'No data yet' }).textContent).toContain('No data yet');
        expect(render({ kind: 'empty' }).textContent).toContain(en.REPORT.BLOCK.NO_DATA);
    });

    it.each(['pie', 'bar', 'line'] as const)('draws a %s', async type => {
        const element = render({
            kind: 'chart',
            type,
            labels: ['New', 'Done'],
            ticks: ['New', 'Done'],
            axisTitle: '',
            isTime: type === 'line',
            isStacked: false,
            series: [{ label: 'Tasks', values: [3, 2], colors: ['#0284c7', '#b85814'] }],
            measure: { kind: 'measure', op: 'count' }
        });
        const image = element.querySelector('img')!;
        await image.decode();

        expect(element.querySelector('canvas')).not.toBeNull();
        expect(image.alt).toBe('Open tasks');
        expect(image.naturalWidth).toBe(1050);
    });

    it('shows a table with a header for every column', () => {
        const element = render({
            kind: 'table',
            head: ['Person', 'Tracked time'],
            rows: [{ label: 'Jana', values: ['1h'] }]
        });
        const texts = (selector: string) =>
            [...element.querySelectorAll(selector)].map(cell => cell.textContent.trim());

        expect(texts('thead th')).toEqual(['Person', 'Tracked time']);
        expect(texts('tbody th, tbody td')).toEqual(['Jana', '1h']);
    });

    it('keeps markup in texts and names visible as text', () => {
        const markup = '<script>alert(1)</script>\n<b>bold</b>';
        const element = render({ kind: 'text', text: markup }, { title: '<i>title</i>' });
        const text = element.querySelector<HTMLElement>('[data-testid="report-text"]')!;

        expect(text.textContent).toBe(markup);
        expect(getComputedStyle(text).whiteSpace).toContain('pre-line');
        expect(element.querySelector('script, b, i')).toBeNull();
        expect(element.querySelector('h2')!.textContent.trim()).toBe('<i>title</i>');
    });

    it('shows no data, an error and notes', () => {
        expect(
            render({ kind: 'empty' }).querySelector('[data-testid="report-no-data"]')!.textContent
        ).toContain('No data');
        expect(
            render({ kind: 'error', text: 'Too slow' }).querySelector('[role="alert"]')!.textContent
        ).toContain('Too slow');
        expect(
            render({ kind: 'empty' }, { notes: ['One', 'Two'] }).querySelectorAll(
                '[data-testid="report-note"]'
            )
        ).toHaveLength(2);
    });

    it('prints a number whole and lets a table continue on the next page', () => {
        const breakInside = (body: ReportBlockBody): string => {
            const element = render(body);
            const restore = applyPrintStyles();
            try {
                return getComputedStyle(element).breakInside;
            } finally {
                restore();
            }
        };
        expect(breakInside({ kind: 'number', text: '1' })).toBe('avoid');
        expect(breakInside({ kind: 'table', head: ['Person'], rows: [] })).toBe('auto');
    });

    it('prints a table without a scroll bar and repeats its header', () => {
        const table = render({
            kind: 'table',
            head: ['Person', 'Tracked time'],
            rows: [{ label: 'Jana', values: ['1h'] }]
        });
        const restore = applyPrintStyles();
        try {
            const styleOf = (selector: string) => getComputedStyle(table.querySelector(selector)!);
            expect(styleOf('thead').display).toBe('table-header-group');
            expect(styleOf('tr').breakInside).toBe('avoid');
            expect(styleOf('[data-testid="report-table"]').overflow).toBe('visible');
        } finally {
            restore();
        }
    });

    it('aligns the columns of a table with their headers', () => {
        const table = render({
            kind: 'table',
            head: ['Person', 'Tracked time'],
            rows: [{ label: 'Jana', values: ['1h'] }]
        });
        const [nameHead, valueHead] = table.querySelectorAll('thead th');
        const name = getComputedStyle(table.querySelector('tbody th')!);
        const value = getComputedStyle(table.querySelector('tbody td')!);

        expect(name.paddingLeft).toBe(getComputedStyle(nameHead).paddingLeft);
        expect(name.paddingBottom).toBe(value.paddingBottom);
        expect(getComputedStyle(valueHead).textAlign).toBe(value.textAlign);
    });

    describe('a table', () => {
        const body: ReportBlockBody = {
            kind: 'table',
            head: ['Person', 'Tracked time'],
            rows: [
                { label: 'Jana', values: ['1h'] },
                { label: 'Peter', values: ['2h'] }
            ]
        };
        const box = (element: Element): DOMRect => element.getBoundingClientRect();
        const borderTop = (element: Element): string => getComputedStyle(element).borderTopWidth;

        it('reaches the edges of the block, with a line above its header only', () => {
            const element = render(body);
            const table = element.querySelector('table')!;

            expect(box(table).left).toBeCloseTo(box(element).left + 1, 0);
            expect(box(table).right).toBeCloseTo(box(element).right - 1, 0);
            expect(box(table).bottom).toBeCloseTo(box(element).bottom - 1, 0);
            expect(borderTop(table.querySelector('thead th')!)).toBe('1px');
            for (const cell of table.querySelectorAll('tbody tr:last-child > *')) {
                expect(getComputedStyle(cell).borderBottomWidth).toBe('0px');
            }
        });

        it('starts its texts below the title', () => {
            const element = render(body);
            const title = box(element.querySelector('h2')!).left;
            const cell = element.querySelector('tbody th')!;
            expect(box(cell).left + parseFloat(getComputedStyle(cell).paddingLeft)).toBeCloseTo(
                title,
                0
            );
        });

        it('has no line above the header without a title', () => {
            const element = render(body, { title: '' });
            const table = element.querySelector('table')!;
            expect(box(table).top).toBeCloseTo(box(element).top + 1, 0);
            expect(borderTop(table.querySelector('thead th')!)).toBe('0px');
        });

        it('leaves room for a note under it', () => {
            const element = render(body, { notes: ['Some groups are not shown.'] });
            const note = box(element.querySelector('[data-testid="report-note"]')!);
            expect(note.top).toBeGreaterThan(box(element.querySelector('table')!).bottom);
            expect(note.bottom).toBeLessThan(box(element).bottom - 5);
        });
    });
});
