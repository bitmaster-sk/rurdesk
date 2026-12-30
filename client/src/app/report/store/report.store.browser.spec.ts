import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { SprintApi } from 'src/app/issue/api/sprint.api.service';
import { ReportFixture } from 'src/testing/report.fixture';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportApi } from '../api/report.api.service';
import { Report, ReportDefinition, ReportQueryRes } from '../model/report.model';
import { ReportStore } from './report.store';

const failure = (status: number, code = '', translateKey?: string) =>
    throwError(() => new HttpErrorResponse({ status, error: { code, message: '', translateKey } }));

describe('ReportStore', () => {
    const api = {
        loadOne$: vi.fn(),
        query$: vi.fn(),
        loadOptions$: vi.fn(),
        updateDefinition$: vi.fn()
    };
    let store: ReportStore;

    beforeEach(() => {
        vi.resetAllMocks();
        api.loadOne$.mockReturnValue(of(ReportFixture.report()));
        api.query$.mockReturnValue(of(ReportFixture.answer()));
        api.loadOptions$.mockReturnValue(of(ReportFixture.options));
        TestBed.configureTestingModule({
            providers: [
                ReportStore,
                { provide: ReportApi, useValue: api },
                { provide: SprintApi, useValue: { loadByProject$: vi.fn() } }
            ]
        });
        store = TestBed.inject(ReportStore);
    });

    it('loads the report, then its data and filter values at once', () => {
        store.load(3, 5, null);

        expect(store.report()?.name).toBe('Weekly');
        expect(api.query$).toHaveBeenCalledTimes(1);
        expect(api.query$).toHaveBeenCalledWith({
            idReport: 5,
            definition: ReportFixture.report().definition,
            filterValues: {},
            tz: Intl.DateTimeFormat().resolvedOptions().timeZone
        });
        expect(api.loadOptions$).toHaveBeenCalledWith(5, ['users']);
        expect(store.data()?.results).toHaveLength(2);
        expect(store.isLoading()).toBe(false);
    });

    it('starts with the filters of the address', () => {
        store.load(3, 5, '{"people":[2],"gone":[1]}');
        expect(api.query$.mock.calls[0][0]).toMatchObject({ filterValues: { people: [2] } });
    });

    it.each([
        ['a missing report', () => failure(404)],
        ['a report of another project', () => of(ReportFixture.report({ idProject: 9 }))]
    ])('says that %s does not exist', (_, answer) => {
        api.loadOne$.mockReturnValue(answer());
        store.load(3, 5, null);

        expect(store.isMissing()).toBe(true);
        expect(store.report()).toBeNull();
        expect(api.query$).not.toHaveBeenCalled();
    });

    it('takes an address without a number for a missing report', () => {
        store.load(3, NaN, null);
        expect(store.isMissing()).toBe(true);
        expect(api.loadOne$).not.toHaveBeenCalled();
    });

    it('offers another try when the report does not load', () => {
        api.loadOne$.mockReturnValueOnce(failure(500));
        store.load(3, 5, '{"people":[2]}');
        expect(store.hasLoadFailed()).toBe(true);

        store.retry();
        expect(store.hasLoadFailed()).toBe(false);
        expect(api.query$.mock.calls[0][0]).toMatchObject({ filterValues: { people: [2] } });
    });

    it('drops the data of the previous report', () => {
        store.load(3, 5, '{"people":[2]}');
        api.loadOne$.mockReturnValue(new Subject());
        store.load(3, 6, null);

        expect(store.report()).toBeNull();
        expect(store.data()).toBeNull();
        expect(store.chosen()).toEqual({});
    });

    it('cancels the previous request and keeps the old data until new ones come', () => {
        store.load(3, 5, null);
        const first = new Subject<ReportQueryRes>();
        const second = new Subject<ReportQueryRes>();
        api.query$.mockReturnValueOnce(first).mockReturnValueOnce(second);

        store.setFilter('people', [1]);
        store.setFilter('people', [1, 2]);

        expect(first.observed).toBe(false);
        expect(store.isLoading()).toBe(true);
        expect(store.data()?.results[0].rows[0].value).toBe(4);
        second.next(ReportFixture.answer(1));
        expect(store.data()?.results[0].rows[0].value).toBe(1);
        expect(store.isLoading()).toBe(false);
        expect(api.query$.mock.lastCall![0]).toMatchObject({ filterValues: { people: [1, 2] } });
        expect(api.updateDefinition$).not.toHaveBeenCalled();
    });

    it('sends an empty choice as a lifted filter and forgets a value equal to the default', () => {
        store.load(3, 5, null);
        store.setFilter('people', []);
        expect(store.chosen()).toEqual({});
        store.setFilter('period', null);
        expect(store.chosen()).toEqual({ period: null });
        store.setFilter('period', { within: '30d' });
        expect(store.chosen()).toEqual({});
    });

    it('shows a busy server and loads the data on another try', () => {
        api.query$.mockReturnValueOnce(failure(503, 'REPORT_BUSY', 'error.report_busy'));
        store.load(3, 5, null);
        expect(store.queryError()).toEqual({ key: 'error.report_busy', isRejected: false });

        store.retry();
        expect(store.queryError()).toBeNull();
        expect(store.data()).not.toBeNull();
        expect(api.loadOne$).toHaveBeenCalledTimes(1);
    });

    it('tells filters the server refuses from other failures and resets them', () => {
        api.query$.mockReturnValueOnce(
            failure(400, 'REPORT_DEFINITION_INVALID', 'error.report_definition_invalid')
        );
        store.load(3, 5, '{"people":"x"}');
        expect(store.queryError()?.isRejected).toBe(true);

        store.resetFilters();
        expect(store.chosen()).toEqual({});
        expect(store.queryError()).toBeNull();
        expect(api.query$).toHaveBeenCalledTimes(2);
    });

    it('notices that the report is gone while it is open', () => {
        store.load(3, 5, null);
        api.query$.mockReturnValueOnce(failure(404));
        store.setFilter('people', [1]);
        expect(store.isMissing()).toBe(true);
    });

    it('keeps the data when the filter values do not load', () => {
        api.loadOptions$.mockReturnValueOnce(failure(503));
        store.load(3, 5, null);
        expect(store.haveOptionsFailed()).toBe(true);
        expect(store.data()).not.toBeNull();

        store.loadOptions();
        expect(store.haveOptionsFailed()).toBe(false);
        expect(store.options()).toEqual(ReportFixture.options);
    });

    it('saves the chosen filters as defaults without a new query', () => {
        store.load(3, 5, '{"people":[2],"period":null}');
        api.updateDefinition$.mockImplementation((_: Report, definition: ReportDefinition) =>
            of(ReportFixture.report({ name: 'Saved', definition }))
        );

        store.saveFilters$().subscribe();

        const [report, definition] = api.updateDefinition$.mock.calls[0];
        expect(report).toMatchObject({ idReport: 5, updateAt: ReportFixture.report().updateAt });
        expect(definition.filters.map((filter: object) => 'default' in filter)).toEqual([
            false,
            true
        ]);
        expect(store.chosen()).toEqual({});
        expect(store.report()?.name).toBe('Saved');
        expect(api.query$).toHaveBeenCalledTimes(1);
    });

    it('keeps a filter changed while the previous ones are being saved', () => {
        store.load(3, 5, '{"people":[2]}');
        const saved = new Subject<Report>();
        api.updateDefinition$.mockReturnValue(saved);
        store.saveFilters$().subscribe();
        const definition = api.updateDefinition$.mock.calls[0][1] as ReportDefinition;

        store.setFilter('people', [1]);
        saved.next(ReportFixture.report({ definition }));

        expect(store.chosen()).toEqual({ people: [1] });
    });

    it('takes over a definition somebody else saved, with the filters on the screen and new data', () => {
        store.load(3, 5, '{"people":[2]}');
        const { definition } = ReportFixture.report();
        const filters = definition.filters.map(filter =>
            filter.id === 'period' ? { ...filter, default: { within: '90d' } } : filter
        );
        store.setReport(ReportFixture.report({ definition: { ...definition, filters } }));

        expect(store.chosen()).toEqual({ period: { within: '30d' }, people: [2] });
        expect(api.query$).toHaveBeenCalledTimes(2);
        expect(api.query$.mock.lastCall![0]).toMatchObject({
            definition: { filters },
            filterValues: { period: { within: '30d' }, people: [2] }
        });
    });

    it('asks for no data after a change of the name', () => {
        store.load(3, 5, null);
        store.setReport(ReportFixture.report({ name: 'Monthly' }));
        expect(store.report()?.name).toBe('Monthly');
        expect(api.query$).toHaveBeenCalledTimes(1);
    });

    describe('when somebody else has changed the report', () => {
        const { definition } = ReportFixture.report();
        const newer = ReportFixture.report({
            updateAt: '2026-12-29T10:00:00Z',
            definition: {
                ...definition,
                filters: definition.filters.map(filter =>
                    filter.id === 'people' ? { ...filter, default: [1] } : filter
                )
            }
        });
        const conflict = () => failure(409, 'REPORT_CHANGED');
        const defaults = (report: ReportDefinition) =>
            Object.fromEntries(report.filters.map(filter => [filter.id, filter.default]));

        beforeEach(() => {
            store.load(3, 5, '{"period":{"within":"7d"}}');
            api.loadOne$.mockReturnValue(of(newer));
            api.updateDefinition$.mockImplementation((_: Report, saved: ReportDefinition) =>
                of(ReportFixture.report({ definition: saved }))
            );
        });

        it('saves the chosen filters over the newer defaults and shows their data', () => {
            api.updateDefinition$.mockReturnValueOnce(conflict());
            store.saveFilters$().subscribe();

            const [report, saved] = api.updateDefinition$.mock.lastCall!;
            expect(report.updateAt).toBe(newer.updateAt);
            expect(defaults(saved)).toEqual({ period: { within: '7d' }, people: [1] });
            expect(defaults(store.report()!.definition)).toEqual(defaults(saved));
            expect(store.chosen()).toEqual({});
            expect(api.query$.mock.lastCall![0]).toMatchObject({
                definition: { filters: newer.definition.filters },
                filterValues: { period: { within: '7d' } }
            });
        });

        it('gives up when the report keeps changing', () => {
            api.updateDefinition$.mockImplementation(conflict);
            const onError = vi.fn();
            store.saveFilters$().subscribe({ error: onError });

            expect(api.updateDefinition$).toHaveBeenCalledTimes(3);
            expect(onError).toHaveBeenCalledTimes(1);
            expect(store.chosen()).toEqual({ period: { within: '7d' } });
        });

        it('notices that the report is gone', () => {
            api.updateDefinition$.mockReturnValueOnce(conflict());
            api.loadOne$.mockReturnValue(failure(404));
            store.saveFilters$().subscribe({ error: () => {} });
            expect(store.isMissing()).toBe(true);
        });
    });

    describe('when another report opens during a save', () => {
        const other = ReportFixture.report({ idReport: 6, name: 'Monthly' });

        beforeEach(() => {
            store.load(3, 5, '{"people":[2]}');
        });

        it('ignores the saved report', () => {
            const saving = new Subject<Report>();
            const onComplete = vi.fn();
            api.updateDefinition$.mockReturnValue(saving);
            store.saveFilters$().subscribe({ complete: onComplete });
            api.loadOne$.mockReturnValue(of(other));
            store.load(3, 6, null);
            saving.next(ReportFixture.report());

            expect(store.report()?.name).toBe('Monthly');
            expect(onComplete).toHaveBeenCalled();
        });

        it('does not save again after a conflict', () => {
            const reloading = new Subject<Report>();
            api.updateDefinition$.mockReturnValue(failure(409, 'REPORT_CHANGED'));
            api.loadOne$.mockReturnValueOnce(reloading).mockReturnValue(of(other));
            store.saveFilters$().subscribe();
            store.load(3, 6, null);
            reloading.next(ReportFixture.report());

            expect(api.updateDefinition$).toHaveBeenCalledTimes(1);
            expect(store.report()?.name).toBe('Monthly');
        });
    });
});
