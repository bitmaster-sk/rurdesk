import { HttpContext, HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { SILENCE_ERROR_TOAST } from 'src/app/core/request-context';
import { SprintApi } from 'src/app/issue/api/sprint.api.service';
import { ReportFixture } from 'src/testing/report.fixture';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportApi } from '../api/report.api.service';
import { ReportDefinitionConverter } from '../converter/report-definition.converter';
import {
    Report,
    ReportBlock,
    ReportDefinition,
    ReportFilterValue,
    ReportQueryRes
} from '../model/report.model';
import { ReportSaveOutcome, ReportStore } from './report.store';

const failure = (status: number, code = '', translateKey?: string) =>
    throwError(() => new HttpErrorResponse({ status, error: { code, message: '', translateKey } }));

describe('ReportStore while the report is edited', () => {
    const api = {
        loadOne$: vi.fn(),
        query$: vi.fn(),
        loadOptions$: vi.fn(),
        updateDefinition$: vi.fn(),
        loadCatalog$: vi.fn()
    };
    const sprintApi = { loadByProject$: vi.fn() };
    const { definition } = ReportFixture.report();
    let store: ReportStore;

    const open = (filters: string | null = null) => {
        store.load(3, 5, filters);
        store.startEdit();
    };
    const change = (id: string, over: Partial<ReportBlock>) => {
        const current = store.definition()!;
        const block = { ...current.blocks.find(known => known.id === id)!, ...over };
        store.edit(ReportDefinitionConverter.withBlock(current, block));
    };
    const withDefault = (id: string, value: ReportFilterValue): ReportDefinition => ({
        ...definition,
        filters: definition.filters.map(filter =>
            filter.id === id ? { ...filter, default: value } : filter
        )
    });
    const resultIds = () => store.data()?.results.map(({ id }) => id);
    const save = () => {
        const seen: (ReportSaveOutcome | 'error')[] = [];
        store.saveEdit$().subscribe({
            next: outcome => seen.push(outcome),
            error: () => seen.push('error')
        });
        return seen;
    };

    beforeEach(() => {
        vi.resetAllMocks();
        api.loadOne$.mockReturnValue(of(ReportFixture.report()));
        api.query$.mockReturnValue(of(ReportFixture.answer()));
        api.loadOptions$.mockReturnValue(of(ReportFixture.options));
        api.loadCatalog$.mockReturnValue(of(ReportFixture.catalog));
        api.updateDefinition$.mockImplementation((_: Report, saved: ReportDefinition) =>
            of(ReportFixture.report({ updateAt: '2026-12-29T10:00:00Z', definition: saved }))
        );
        sprintApi.loadByProject$.mockReturnValue(of([{ name: 'Sprint 1' }, { name: 'Sprint 1' }]));
        TestBed.configureTestingModule({
            providers: [
                ReportStore,
                { provide: ReportApi, useValue: api },
                { provide: SprintApi, useValue: sprintApi }
            ]
        });
        store = TestBed.inject(ReportStore);
    });

    describe('with a draft of an agent', () => {
        const draft: ReportDefinition = {
            ...definition,
            blocks: [{ ...definition.blocks[0], title: 'From the agent' }]
        };
        const titles = () => store.definition()!.blocks.map(({ title }) => title);

        it('takes the draft over as an unsaved change and asks for its data', () => {
            open();
            api.query$.mockClear();

            store.takeContent({ ...draft, filters: [] }, true);

            expect(titles()).toEqual(['From the agent']);
            expect(store.isChanged()).toBe(true);
            expect(api.query$).toHaveBeenCalledTimes(1);
            expect(store.canUndo()).toBe(true);
        });

        it('opens the report for changes first, also after the catalog did not load', () => {
            api.loadCatalog$.mockReturnValueOnce(failure(500));
            store.load(3, 5, null);

            store.takeContent(draft, false);
            expect(store.isEditing()).toBe(false);
            store.startEdit();

            expect(titles()).toEqual(['From the agent']);
            expect(store.canUndo()).toBe(false);
        });

        it('returns to the content before the draft', () => {
            open();
            change('open', { title: 'By hand' });
            store.takeContent(draft, true);

            store.undoDraft();

            expect(titles()).toEqual(['By hand', 'New tasks']);
            expect(store.canUndo()).toBe(false);
        });

        it.each([
            ['a change by hand', () => change('open', { title: 'Mine' })],
            ['a save', () => save()],
            ['a cancel', () => store.cancelEdit()],
            ['another message', () => store.setLocked(true)]
        ])('offers no undo after %s', (_, act) => {
            open();
            store.takeContent(draft, true);

            act();

            expect(store.canUndo()).toBe(false);
        });

        it('changes, saves and cancels nothing while it is locked, but filters', () => {
            open();
            change('open', { title: 'By hand' });
            store.setLocked(true);

            change('open', { title: 'Late' });
            store.cancelEdit();
            expect(save()).toEqual([]);
            store.setFilter('people', [2]);

            expect(titles()).toEqual(['By hand', 'New tasks']);
            expect(api.updateDefinition$).not.toHaveBeenCalled();
            expect(store.chosen()).toEqual({ people: [2] });

            store.setLocked(false);
            change('open', { title: 'Late' });
            expect(titles()[0]).toBe('Late');
        });
    });

    describe('start', () => {
        it('needs the catalog and can be tried again', () => {
            api.loadCatalog$.mockReturnValueOnce(failure(500));
            open();
            expect(store.isEditing()).toBe(false);
            expect(store.hasEditFailed()).toBe(true);

            store.startEdit();
            expect(store.isEditing()).toBe(true);
            expect(store.hasEditFailed()).toBe(false);
            expect(store.isChanged()).toBe(false);
            expect(api.query$).toHaveBeenCalledTimes(1);
        });

        it('loads the values of all conditions, each sprint name once', () => {
            open();
            expect(api.loadOptions$.mock.lastCall).toEqual([
                5,
                ['users', 'states', 'severities', 'issueTypes', 'tags']
            ]);
            const [idProject, context] = sprintApi.loadByProject$.mock.lastCall as [
                number,
                HttpContext
            ];
            expect(idProject).toBe(3);
            expect(context.get(SILENCE_ERROR_TOAST)).toBe(true);
            expect(store.options()?.sprints).toEqual([{ name: 'Sprint 1' }]);
            expect(store.options()?.users).toHaveLength(2);
        });

        it.each([
            [
                'a filter',
                {
                    ...definition,
                    filters: [
                        { id: 'p', control: 'projects' as const, targets: { issue: 'project' } }
                    ]
                }
            ],
            [
                'a condition',
                {
                    ...definition,
                    blocks: [
                        {
                            ...definition.blocks[0],
                            query: {
                                ...definition.blocks[0].query!,
                                where: { projects: [3] }
                            }
                        }
                    ]
                }
            ]
        ])('asks for projects only when %s uses them', (_, used) => {
            api.loadOne$.mockReturnValue(of(ReportFixture.report({ definition: used })));
            open();
            expect(api.loadOptions$.mock.lastCall![1]).toContain('projects');
        });

        it('keeps the other values when the sprints do not load', () => {
            sprintApi.loadByProject$.mockReturnValueOnce(failure(500));
            open();
            expect(store.isEditing()).toBe(true);
            expect(store.haveOptionsFailed()).toBe(true);
            expect(store.options()?.users).toHaveLength(2);
            expect(store.options()?.sprints).toBeUndefined();

            store.loadOptions();
            expect(store.haveOptionsFailed()).toBe(false);
            expect(store.options()?.sprints).toHaveLength(1);
        });

        it('forgets a start that another report interrupted', () => {
            const catalog = new Subject();
            api.loadCatalog$.mockReturnValue(catalog);
            open();
            api.loadOne$.mockReturnValue(of(ReportFixture.report({ idReport: 6 })));
            store.load(3, 6, null);
            catalog.next(ReportFixture.catalog);
            expect(store.isEditing()).toBe(false);
        });
    });

    describe('data', () => {
        it('come from the edited definition, not from the saved one', () => {
            open();
            change('open', {
                type: 'table',
                query: { ...definition.blocks[0].query!, groupBy: [] }
            });

            expect(api.query$).toHaveBeenCalledTimes(2);
            expect(api.query$.mock.lastCall![0]).toMatchObject({
                idReport: 5,
                definition: store.definition()
            });
            expect(store.isChanged()).toBe(true);
            expect(store.report()!.definition).toEqual(definition);
        });

        it('stay when only the look changes', () => {
            open();
            change('open', { w: 12, title: 'Other' });
            store.edit(ReportDefinitionConverter.moveBlock(store.definition()!, 0, 1));
            expect(api.query$).toHaveBeenCalledTimes(1);
            expect(store.isChanged()).toBe(true);
        });

        it('of a changed block go away, the others stay', () => {
            open();
            api.query$.mockReturnValue(new Subject());
            change('open', { type: 'table' });
            expect(resultIds()).toEqual(['new']);
            expect(store.isLoading()).toBe(true);
        });

        it('of an edited type never reach the saved block after a cancel', () => {
            open();
            change('open', { type: 'table' });
            expect(resultIds()).toEqual(['open', 'new']);

            api.query$.mockReturnValue(new Subject());
            store.cancelEdit();
            expect(store.isEditing()).toBe(false);
            expect(store.definition()).toEqual(definition);
            expect(resultIds()).toEqual(['new']);
            expect(api.query$).toHaveBeenCalledTimes(3);
        });

        it('need no request after a cancel without a change of them', () => {
            open();
            change('open', { w: 12 });
            store.cancelEdit();
            expect(store.definition()).toEqual(definition);
            expect(api.query$).toHaveBeenCalledTimes(1);
        });

        it('wait while the query is paused and come after it', () => {
            open();
            const running = new Subject<ReportQueryRes>();
            api.query$.mockReturnValueOnce(running);
            change('open', { type: 'table' });
            store.pauseQuery();
            expect(running.observed).toBe(false);
            change('new', { type: 'table' });
            expect(api.query$).toHaveBeenCalledTimes(2);

            store.resumeQuery();
            expect(api.query$).toHaveBeenCalledTimes(3);
            expect(store.isLoading()).toBe(false);

            store.pauseQuery();
            store.resumeQuery();
            expect(api.query$).toHaveBeenCalledTimes(3);
        });

        it('that say the report is gone do not take the work away', () => {
            open();
            api.query$.mockReturnValueOnce(failure(404));
            change('open', { type: 'table' });
            expect(store.isMissing()).toBe(false);
            expect(store.isChanged()).toBe(true);
            expect(store.queryError()).toEqual({ key: 'REPORT.EDIT.GONE', isRejected: false });

            api.query$.mockReturnValueOnce(failure(404));
            store.cancelEdit();
            expect(store.isMissing()).toBe(true);
        });
    });

    describe('filters', () => {
        it('show a changed default and forget it as a choice after the save', () => {
            open();
            store.edit(withDefault('period', { within: '90d' }));
            expect(store.chosen()).toEqual({});
            expect(api.query$).toHaveBeenCalledTimes(2);

            expect(save()).toEqual(['saved']);
            expect(store.chosen()).toEqual({});
            expect(store.definition()!.filters[0].default).toEqual({ within: '90d' });
            expect(api.query$).toHaveBeenCalledTimes(2);
        });

        it('keep what the user chose through an edit and the save', () => {
            open('{"people":[2]}');
            store.edit(withDefault('period', { within: '90d' }));
            save();
            expect(store.chosen()).toEqual({ people: [2] });
        });

        it('lose the value of a deleted filter', () => {
            open('{"people":[2]}');
            store.edit({ ...definition, filters: [definition.filters[0]] });
            expect(store.chosen()).toEqual({});
            expect(api.query$.mock.lastCall![0]).toMatchObject({ filterValues: {} });
        });
    });

    describe('save', () => {
        const base = ReportFixture.report();
        const conflict = () => failure(409, 'REPORT_CHANGED');
        const theirs = ReportFixture.report({
            updateAt: '2026-12-29T09:00:00Z',
            definition: withDefault('people', [1])
        });

        beforeEach(() => {
            open();
            change('open', { w: 12 });
        });

        it('sends the edited definition with the time the edit began at', () => {
            const edited = store.definition();
            expect(save()).toEqual(['saved']);
            const [report, sent] = api.updateDefinition$.mock.calls[0] as [Report, unknown];
            expect(report.updateAt).toBe(base.updateAt);
            expect(sent).toEqual(edited);
            expect(store.isEditing()).toBe(false);
            expect(store.report()!.updateAt).toBe('2026-12-29T10:00:00Z');
            expect(api.query$).toHaveBeenCalledTimes(1);
        });

        it('goes on without a question when only the name changed meanwhile', () => {
            api.updateDefinition$.mockReturnValueOnce(conflict());
            api.loadOne$.mockReturnValue(of({ ...theirs, name: 'Renamed', definition }));
            expect(save()).toEqual(['saved']);
            expect((api.updateDefinition$.mock.lastCall![0] as Report).updateAt).toBe(
                theirs.updateAt
            );
        });

        it('asks after a change of the content and then overwrites it', () => {
            const edited = store.definition();
            api.updateDefinition$.mockReturnValueOnce(conflict());
            api.loadOne$.mockReturnValue(of(theirs));
            expect(save()).toEqual(['conflict']);
            expect(store.definition()).toEqual(edited);
            expect(store.isSaving()).toBe(false);

            const seen = vi.fn();
            store.overwrite$().subscribe(seen);
            expect(seen).toHaveBeenCalledWith('saved');
            const [report, sent] = api.updateDefinition$.mock.lastCall! as [Report, unknown];
            expect(report.updateAt).toBe(theirs.updateAt);
            expect(sent).toEqual(edited);
        });

        it('asks again when the content changes before it is overwritten', () => {
            api.updateDefinition$.mockReturnValueOnce(conflict()).mockReturnValueOnce(conflict());
            api.loadOne$.mockReturnValue(of(theirs));
            save();
            const seen = vi.fn();
            store.overwrite$().subscribe(seen);
            expect(seen.mock.calls).toEqual([['conflict']]);
        });

        it.each([
            ['the save', () => api.updateDefinition$.mockReturnValueOnce(failure(404))],
            [
                'the load after a conflict',
                () => {
                    api.updateDefinition$.mockReturnValueOnce(conflict());
                    api.loadOne$.mockReturnValue(failure(404));
                }
            ]
        ])('keeps the work when %s finds no report', (_, prepare) => {
            prepare();
            expect(save()).toEqual(['gone']);
            expect(store.isChanged()).toBe(true);
            expect(store.isMissing()).toBe(false);
        });

        it('shows the newer report after a cancel and edits that one next', () => {
            const theirs = ReportFixture.report({
                updateAt: '2026-12-29T09:00:00Z',
                definition: { ...definition, blocks: [definition.blocks[1]] }
            });
            open('{"people":[2]}');
            change(definition.blocks[0].id, { w: 12 });
            api.updateDefinition$.mockReturnValueOnce(conflict());
            api.loadOne$.mockReturnValue(of(theirs));
            expect(save()).toEqual(['conflict']);
            api.query$.mockClear();
            api.loadOptions$.mockClear();

            store.cancelEdit();
            expect(store.report()).toEqual(theirs);
            expect(store.definition()).toEqual(theirs.definition);
            expect(store.chosen()).toEqual({ people: [2] });
            expect(api.query$.mock.lastCall![0]).toMatchObject({ definition: theirs.definition });
            expect(api.loadOptions$).toHaveBeenCalledTimes(1);

            store.startEdit();
            change(theirs.definition.blocks[0].id, { w: 12 });
            expect(save()).toEqual(['saved']);
            expect((api.updateDefinition$.mock.lastCall![0] as Report).updateAt).toBe(
                theirs.updateAt
            );
        });

        it('shows no report after a cancel when it is gone', () => {
            open();
            change(definition.blocks[0].id, { w: 12 });
            api.updateDefinition$.mockReturnValueOnce(failure(404));
            expect(save()).toEqual(['gone']);
            expect(store.isMissing()).toBe(false);

            store.cancelEdit();
            expect(store.isMissing()).toBe(true);
            expect(store.report()).toBeNull();
        });

        it('keeps the work after another failure', () => {
            api.updateDefinition$.mockReturnValueOnce(failure(400));
            expect(save()).toEqual(['error']);
            expect(store.isChanged()).toBe(true);
            expect(store.isSaving()).toBe(false);
        });

        it('takes no further change while it runs', () => {
            const saving = new Subject<Report>();
            api.updateDefinition$.mockReturnValue(saving);
            save();
            expect(store.isSaving()).toBe(true);
            const sent = store.definition();
            change('new', { w: 3 });
            store.cancelEdit();
            expect(store.definition()).toEqual(sent);
        });
    });

    it('drops the edit when another report opens', () => {
        open();
        change('open', { w: 12 });
        store.load(3, 6, null);
        expect(store.isEditing()).toBe(false);
        expect(store.isChanged()).toBe(false);
    });

    it('forgets the work on request without asking for data', () => {
        open();
        change('open', { type: 'table' });
        store.discardEdit();
        expect(store.isEditing()).toBe(false);
        expect(api.query$).toHaveBeenCalledTimes(2);
    });
});
