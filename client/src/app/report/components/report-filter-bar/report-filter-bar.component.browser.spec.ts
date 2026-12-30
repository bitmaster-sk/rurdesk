import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TablerIconComponent } from '@tabler/icons-angular';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { ReportFixture } from 'src/testing/report.fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReportDefinition, ReportFilterValues, ReportOptions } from '../../model/report.model';
import { ReportFilterBarComponent } from './report-filter-bar.component';
import 'src/styles.scss';
import 'src/tailwind.css';

const { definition } = ReportFixture.report();

describe('ReportFilterBarComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), FormsModule, UiModule, TablerIconComponent],
            declarations: [ReportFilterBarComponent]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    afterEach(() => {
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
    });

    async function render(over: {
        definition?: ReportDefinition;
        values?: ReportFilterValues;
        options?: ReportOptions | null;
        haveOptionsFailed?: boolean;
    }) {
        const fixture = TestBed.createComponent(ReportFilterBarComponent);
        const changes: unknown[] = [];
        const retries: unknown[] = [];
        fixture.componentInstance.changed.subscribe(change => changes.push(change));
        fixture.componentInstance.optionsRetried.subscribe(() => retries.push(true));
        const inputs = {
            definition,
            values: { period: { within: '30d' }, people: null },
            options: ReportFixture.options,
            haveOptionsFailed: false,
            ...over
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
        const element = fixture.nativeElement as HTMLElement;
        const trigger = (id: string) =>
            element.querySelector<HTMLElement>(
                `[data-testid="report-filter-${id}"] [role="combobox"]`
            )!;
        return { fixture, element, changes, retries, trigger, settle };
    }

    const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];

    it('labels every filter and shows its value', async () => {
        const { element, trigger } = await render({
            values: { period: { from: '2026-12-01' }, people: [2, 9] }
        });
        const labels = [...element.querySelectorAll('label')].map(node => node.textContent.trim());

        expect(labels).toEqual(['Created', 'Assignee']);
        expect(trigger('period').textContent).toContain('From Dec 1, 2026');
        expect(trigger('people').textContent).toContain('Peter, Unknown user');
    });

    it('tells filters of people by their fields', async () => {
        const [period, people] = definition.filters;
        const author = { ...people, id: 'author', targets: { issue: 'author' } };
        const { element } = await render({
            definition: { ...definition, filters: [period, people, author] },
            values: {}
        });
        expect([...element.querySelectorAll('label')].map(node => node.textContent.trim())).toEqual(
            ['Created', 'Assignee', 'Author']
        );
    });

    it('reports a chosen person and a chosen window', async () => {
        const { changes, trigger, settle } = await render({});
        trigger('people').click();
        await settle();
        options()
            .find(option => option.textContent.includes('Peter'))!
            .click();
        await settle();
        expect(changes).toEqual([{ id: 'people', value: [2] }]);

        trigger('period').click();
        await settle();
        [...document.querySelectorAll<HTMLElement>('.ui-date-range-select__preset')][0].click();
        expect(changes.at(-1)).toEqual({ id: 'period', value: { within: '7d' } });
    });

    it('names the window of the report among the usual ones', async () => {
        const [period, people] = definition.filters;
        const filters = [{ ...period, default: { within: '14d' } }, people];
        const { trigger } = await render({
            definition: { ...definition, filters },
            values: { period: { within: '14d' }, people: null }
        });
        expect(trigger('period').textContent).toContain('Last 14 days');
    });

    it.each([
        [99, true],
        [100, false]
    ])('with %s people offers to select all: %s', async (count, isOffered) => {
        const users = Array.from({ length: count }, (_, index) => ({
            idUser: index + 1,
            name: `User ${index}`
        }));
        const { trigger, settle } = await render({ options: { users } });
        trigger('people').click();
        await settle();
        const toggle = document.querySelector('[aria-label="Select all options"]');
        expect(toggle !== null).toBe(isOffered);
    });

    it('turns off a filter whose own values did not load', async () => {
        const { trigger } = await render({ options: { sprints: [{ name: 'Sprint 1' }] } });
        expect(trigger('people').getAttribute('aria-disabled')).toBe('true');
    });

    it('turns off only the filters whose values did not load', async () => {
        const { element, retries, trigger } = await render({
            options: null,
            haveOptionsFailed: true
        });
        expect(trigger('people').getAttribute('aria-disabled')).toBe('true');
        expect(trigger('period').getAttribute('aria-disabled')).not.toBe('true');

        element
            .querySelector<HTMLButtonElement>('[data-testid="report-options-retry"] button')!
            .click();
        expect(retries).toEqual([true]);
    });

    it('puts the filters next to each other and marks severities with their color', async () => {
        const [period, people] = definition.filters;
        const severity = {
            ...people,
            id: 'severity',
            control: 'severities' as const,
            targets: { issue: 'severity' }
        };
        const { trigger, settle } = await render({
            definition: { ...definition, filters: [period, severity] },
            values: {},
            options: { severities: [{ name: 'High', color: '#ff0000' }] }
        });
        expect(trigger('period').getBoundingClientRect().top).toBeCloseTo(
            trigger('severity').getBoundingClientRect().top,
            0
        );

        trigger('severity').click();
        await settle();
        const dot = options()
            .find(option => option.textContent.includes('High'))!
            .querySelector<HTMLElement>('[style*="background"]')!;
        expect(dot.offsetWidth).toBeGreaterThan(5);
        expect(dot.offsetHeight).toBe(dot.offsetWidth);
    });
});
