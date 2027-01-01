import { HttpErrorResponse } from '@angular/common/http';
import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
    IconAlertCircle,
    IconPlus,
    IconTrash,
    IconX,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { Observable, Subject, of, throwError } from 'rxjs';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { ReportFixture } from 'src/testing/report.fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportApi } from '../../api/report.api.service';
import { ReportBlockFormConverter } from '../../converter/report-block-form.converter';
import { ReportBlockView } from '../../entity/report-block-view.entity';
import { ReportBlock, ReportFilterValues, ReportQueryReq } from '../../model/report.model';
import { ReportValueInputComponent } from '../report-value-input/report-value-input.component';
import { ReportBlockDialogComponent } from './report-block-dialog.component';
import 'src/styles.scss';
import 'src/tailwind.css';

const { catalog } = ReportFixture;
const { definition } = ReportFixture.report();
const OPEN = definition.blocks[0];
const DEBOUNCE = 400;

@Component({
    selector: 'app-report-block',
    template: '{{ view().title }}: {{ body() }}',
    standalone: false
})
class BlockStub {
    public readonly view = input.required<ReportBlockView>();
    protected body(): string {
        const { body } = this.view();
        return 'text' in body ? (body.text ?? body.kind) : body.kind;
    }
}

const later = (time = DEBOUNCE + 100) => new Promise(resolve => setTimeout(resolve, time));

describe('ReportBlockDialogComponent', () => {
    const api = { query$: vi.fn<(req: ReportQueryReq) => Observable<unknown>>() };

    beforeEach(async () => {
        vi.resetAllMocks();
        api.query$.mockImplementation(({ blockIds, definition: { blocks } }) => {
            const result = ReportFixture.number(blockIds![0], 4);
            const isGrouped = !!blocks.find(({ id }) => id === result.id)?.query?.groupBy;
            return of({ results: [isGrouped ? { ...result, rows: [] } : result] });
        });
        await TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), FormsModule, UiModule, TablerIconComponent],
            declarations: [ReportBlockDialogComponent, ReportValueInputComponent, BlockStub],
            providers: [
                provideRouter([]),
                provideTablerIcons({ IconAlertCircle, IconPlus, IconTrash, IconX }),
                { provide: ReportApi, useValue: api }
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

    async function render(block: ReportBlock = OPEN, chosen: ReportFilterValues = {}) {
        const fixture = TestBed.createComponent(ReportBlockDialogComponent);
        const applied: ReportBlock[] = [];
        const onClosed = vi.fn();
        fixture.componentInstance.applied.subscribe(value => applied.push(value));
        fixture.componentInstance.closed.subscribe(onClosed);
        const inputs = {
            block,
            isNew: false,
            idReport: 5,
            definition,
            chosen,
            catalog,
            options: { ...ReportFixture.options, states: [{ name: 'New' }], sprints: [] },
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
        const find = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
        const button = (id: string) => find(id)!.querySelector('button')!;
        const click = async (id: string) => {
            button(id).click();
            await settle();
        };
        const options = async (id: string) => {
            document.getElementById(id)!.click();
            await settle();
            return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
        };
        const choose = async (id: string, label: string) => {
            (await options(id)).find(option => option.textContent.trim() === label)!.click();
            await settle();
        };
        const pickMenu = async (label: string) => {
            [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
                .find(item => item.textContent.trim() === label)!
                .click();
            await settle();
        };
        const type = async (id: string, value: string) => {
            const field = document.getElementById(id) as HTMLInputElement;
            field.value = value;
            field.dispatchEvent(new Event('input'));
            await settle();
        };
        const preview = () => find('report-block-preview')!.textContent.trim();
        const pass = async () => {
            await later();
            await settle();
        };
        return {
            applied,
            onClosed,
            find,
            button,
            click,
            options,
            choose,
            pickMenu,
            type,
            preview,
            pass
        };
    }

    describe('form', () => {
        it('offers the types and measures of the catalog in words', async () => {
            const { options } = await render();
            const texts = (nodes: HTMLElement[]) => nodes.map(node => node.textContent.trim());
            expect(texts(await options('report-block-type'))).toEqual([
                'Number',
                'Pie chart',
                'Bar chart',
                'Line chart',
                'Table',
                'Text'
            ]);
            document.getElementById('report-block-type')!.click();
            expect(texts(await options('report-block-measure'))).toEqual(
                expect.arrayContaining(['Average points', 'Median cycle time'])
            );
        });

        it('applies a changed block', async () => {
            const { type, choose, click, applied } = await render();
            await type('report-block-title', ' Open by person ');
            await choose('report-block-type', 'Table');
            await choose('report-block-width', 'Full width');
            await choose('report-block-group-0', 'Created');
            await choose('report-block-bucket', 'By month');
            await choose('report-block-group-1', 'Assignee');
            await click('report-block-apply');
            expect(applied).toEqual([
                expect.objectContaining({
                    id: 'open',
                    type: 'table',
                    title: 'Open by person',
                    w: 12,
                    query: expect.objectContaining({
                        groupBy: [{ field: 'createdAt', bucket: 'month' }, { field: 'assignee' }]
                    }) as unknown
                })
            ]);
        });

        it('has a limit and an order only next to groups without a time', async () => {
            const { choose, type, click, applied } = await render();
            const limit = () => document.getElementById('report-block-limit');
            expect(limit()).toBeNull();
            await choose('report-block-type', 'Bar chart');
            expect((limit() as HTMLInputElement).value).toBe('20');
            await type('report-block-limit', '5');
            await choose('report-block-order', 'By name');
            await click('report-block-apply');
            expect(applied[0].query).toMatchObject({ limit: 5, order: 'label' });

            await choose('report-block-group-0', 'Created');
            expect(limit()).toBeNull();
        });

        it('cannot be applied with a wrong value', async () => {
            const { type, button } = await render({
                ...OPEN,
                type: 'bar',
                query: { ...OPEN.query!, groupBy: [{ field: 'state' }] }
            });
            expect(button('report-block-apply').disabled).toBe(false);
            await type('report-block-title', '');
            expect(button('report-block-apply').disabled).toBe(true);
            await type('report-block-title', 'A');
            await type('report-block-limit', '101');
            expect(button('report-block-apply').disabled).toBe(true);
        });

        it('adds, fills and removes a condition', async () => {
            const { click, pickMenu, choose, button, applied, find } = await render({
                ...OPEN,
                query: { entity: 'issue', measure: { op: 'count' } }
            });
            await click('report-condition-add');
            await pickMenu('Status');
            expect(button('report-block-apply').disabled).toBe(true);
            await choose('report-condition-states', 'New');
            await click('report-block-apply');
            expect(applied[0].query!.where).toEqual({ states: ['New'] });

            await click('report-condition-remove-states');
            expect(find('report-condition-remove-states')).toBeNull();
            await click('report-block-apply');
            expect(applied[1].query).not.toHaveProperty('where');
        });

        it('keeps a condition it does not understand', async () => {
            const where = { moods: ['Good'] };
            const { find, click, applied } = await render({
                ...OPEN,
                query: { ...OPEN.query!, where }
            });
            expect(find('report-block-conditions')!.textContent).toContain(
                en.REPORT.BLOCK_FORM.CONDITION_UNKNOWN
            );
            await click('report-block-apply');
            expect(applied[0].query!.where).toEqual(where);
        });

        it('switches a report filter off, to another field and back', async () => {
            const { choose, click, applied } = await render({ ...OPEN, filters: undefined });
            await choose('report-exception-period', 'Ignored by this block');
            await click('report-block-apply');
            await choose('report-exception-period', 'Used for Updated instead');
            await click('report-block-apply');
            await choose('report-exception-period', 'Used for Created');
            await click('report-block-apply');
            expect(applied.map(({ filters }) => filters)).toEqual([
                { period: null },
                { period: 'updatedAt' },
                undefined
            ]);
        });

        it('changes nothing when it is cancelled', async () => {
            const { type, click, applied, onClosed } = await render();
            await type('report-block-title', 'Other');
            await click('report-block-cancel');
            expect(applied).toEqual([]);
            expect(onClosed).toHaveBeenCalled();
        });
    });

    describe('preview', () => {
        it('computes the edited block only, with the filters of the page', async () => {
            const { choose, pass, preview } = await render(OPEN, { people: [2] });
            await choose('report-block-entity', 'Time entries');
            await pass();
            const [request] = api.query$.mock.lastCall!;
            expect(request).toMatchObject({
                idReport: 5,
                blockIds: ['open'],
                filterValues: { people: [2] }
            });
            expect(request.tz).toBeTruthy();
            expect(request.definition.blocks.map(({ id }) => id)).toEqual(['open', 'new']);
            expect(request.definition.blocks[0].query!.entity).toBe('track');
            expect(preview()).toBe('Open tasks: 4');
        });

        it('computes a block that is not in the report yet', async () => {
            const { pass } = await render({ ...ReportBlockFormConverter.create(catalog, 'x') });
            await pass();
            const [request] = api.query$.mock.lastCall!;
            expect(request.blockIds).toEqual(['x']);
            expect(request.definition.blocks).toHaveLength(3);
        });

        it('sends one request for quick changes and none for the look', async () => {
            const { choose, type, pass, preview } = await render();
            await pass();
            api.query$.mockClear();
            await choose('report-block-measure', 'Points');
            await choose('report-block-measure', 'Average points');
            await pass();
            expect(api.query$).toHaveBeenCalledTimes(1);

            await type('report-block-title', 'Other');
            await pass();
            expect(api.query$).toHaveBeenCalledTimes(1);
            expect(preview()).toBe('Other: 4');
        });

        it('never draws an old result with a new type', async () => {
            const { choose, pass, preview } = await render();
            await pass();
            const running = new Subject();
            api.query$.mockReturnValue(running);
            await choose('report-block-type', 'Pie chart');
            expect(preview()).toBe('Open tasks: loading');
            await pass();
            expect(running.observed).toBe(true);

            await choose('report-block-type', 'Line chart');
            expect(running.observed).toBe(false);
        });

        it('sends nothing while a value is wrong or for a text', async () => {
            const { choose, click, pickMenu, pass, find } = await render();
            await pass();
            api.query$.mockClear();
            await click('report-condition-add');
            await pickMenu('Status');
            await pass();
            expect(find('report-block-preview')!.textContent).toContain(
                en.REPORT.BLOCK_FORM.PREVIEW_INVALID
            );
            await choose('report-block-type', 'Text');
            await pass();
            expect(api.query$).not.toHaveBeenCalled();
        });

        it('can be tried again while the block can still be applied', async () => {
            api.query$.mockReturnValueOnce(
                throwError(
                    () =>
                        new HttpErrorResponse({
                            status: 503,
                            error: { code: 'REPORT_BUSY', translateKey: 'error.report_busy' }
                        })
                )
            );
            const { pass, find, button, click, preview } = await render();
            await pass();
            expect(find('report-block-preview')!.textContent).toContain(en.error.report_busy);
            expect(button('report-block-apply').disabled).toBe(false);

            await click('report-preview-retry');
            await pass();
            expect(preview()).toBe('Open tasks: 4');
        });
    });
});
