import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { TablerIconComponent } from '@tabler/icons-angular';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { ReportFixture } from 'src/testing/report.fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReportOptions, ReportOptionSource, ReportValueKind } from '../../model/report.model';
import { ReportValueInputComponent } from './report-value-input.component';
import 'src/styles.scss';
import 'src/tailwind.css';

describe('ReportValueInputComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), FormsModule, UiModule, TablerIconComponent],
            declarations: [ReportValueInputComponent]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    afterEach(() => {
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
    });

    async function render(over: {
        kind: ReportValueKind;
        source?: ReportOptionSource;
        value: unknown;
        isNullable?: boolean;
        options?: ReportOptions | null;
    }) {
        const fixture = TestBed.createComponent(ReportValueInputComponent);
        const changes: unknown[] = [];
        fixture.componentInstance.changed.subscribe(value => changes.push(value));
        const inputs = {
            inputId: 'value',
            isNullable: false,
            options: { ...ReportFixture.options, sprints: [{ name: 'Sprint 1' }] },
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
        const trigger = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
            '[role="combobox"]'
        )!;
        const open = async () => {
            trigger.click();
            await settle();
            return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
        };
        return { changes, trigger, open, settle };
    }

    const texts = (nodes: HTMLElement[]) => nodes.map(node => node.textContent.trim());

    it('offers "No value" only where it has a meaning', async () => {
        const people = { kind: 'users', source: 'users', value: [] } as const;
        const nullable = await render({ ...people, isNullable: true });
        expect(texts(await nullable.open())).toEqual(['Jana', 'Peter', 'No value']);
        nullable.trigger.click();
        await nullable.settle();

        const required = await render(people);
        expect(texts(await required.open())).toEqual(['Jana', 'Peter']);
    });

    it('reports the chosen values', async () => {
        const { open, changes, settle } = await render({
            kind: 'names',
            source: 'sprints',
            value: []
        });
        (await open())[0].click();
        await settle();
        expect(changes).toEqual([['Sprint 1']]);
    });

    it('keeps a value that is no longer offered', async () => {
        const { trigger, open } = await render({
            kind: 'names',
            source: 'sprints',
            value: ['Gone']
        });
        expect(trigger.textContent).toContain('Gone');
        expect(texts(await open())).toEqual(['Sprint 1', 'Gone']);
    });

    it('is off without the offered values and still shows its own', async () => {
        const { trigger } = await render({
            kind: 'names',
            source: 'tags',
            value: ['Bug'],
            options: {}
        });
        expect(trigger.getAttribute('aria-disabled')).toBe('true');
        expect(trigger.textContent).toContain('Bug');
    });

    it('chooses open or closed', async () => {
        const { trigger, open, changes, settle } = await render({ kind: 'flag', value: true });
        expect(trigger.textContent).toContain('Open');
        (await open()).find(option => option.textContent.includes('Closed'))!.click();
        await settle();
        expect(changes).toEqual([false]);
    });

    it('chooses a period', async () => {
        const { trigger, changes, settle } = await render({
            kind: 'period',
            value: { within: '30d' }
        });
        expect(trigger.textContent).toContain('Last 30 days');
        trigger.click();
        await settle();
        document.querySelector<HTMLElement>('.ui-date-range-select__preset')!.click();
        expect(changes).toEqual([{ within: '7d' }]);
    });
});
