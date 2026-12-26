import { DestroyRef, Injector } from '@angular/core';
import { Observable, Subject, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { Fixtures } from 'src/testing/fixtures';
import { IssueRelationApi } from '../api/issue-relation.api.service';
import { IssueRelationDirection } from '../constants/issue-relation-direction.enum';
import { IssueRelationType } from '../constants/issue-relation-type.enum';
import { ReadIssueRelationDto } from '../model/issue-relation.model';
import { IssueRelationStore } from './issue-relation.store';

const PROJECT = 1;

describe('IssueRelationStore', () => {
    let relation$: Subject<unknown>;
    let issue$: Subject<unknown>;
    const load = vi.fn<(idProject: number, id: number) => Observable<ReadIssueRelationDto[]>>();
    let store: IssueRelationStore;

    const parentOf = (child: number, parent: number, idIssueRelation = parent) =>
        Fixtures.relation({
            idIssueRelation,
            relationType: IssueRelationType.Hierarchy,
            direction: IssueRelationDirection.Inbound,
            from: Fixtures.relationRef({ idIssuePublic: parent }),
            to: Fixtures.relationRef({ idIssuePublic: child })
        });
    const related = (from: number, to: number, overrides: Partial<ReadIssueRelationDto> = {}) =>
        Fixtures.relation({
            idIssueRelation: 100 + to,
            from: Fixtures.relationRef({ idIssuePublic: from }),
            to: Fixtures.relationRef({ idIssuePublic: to }),
            ...overrides
        });
    const loadsOf = (id: number) => load.mock.calls.filter(call => call[1] === id).length;

    beforeEach(() => {
        vi.useFakeTimers();
        relation$ = new Subject();
        issue$ = new Subject();
        load.mockReset().mockReturnValue(of([]));
        store = Injector.create({
            providers: [
                IssueRelationStore,
                { provide: IssueRelationApi, useValue: { loadForIssue$: load } },
                { provide: NoticeService, useValue: { relation$, issue$ } },
                {
                    provide: DestroyRef,
                    useValue: { destroyed: false, onDestroy: () => () => undefined }
                }
            ]
        }).get(IssueRelationStore);
    });

    afterEach(() => vi.useRealTimers());

    it('loads the relations of the open task once', () => {
        load.mockReturnValueOnce(of([related(10, 20)]));
        store.open(PROJECT, 10);
        store.open(PROJECT, 10);

        expect(store.relations().map(r => r.to.idIssuePublic)).toEqual([20]);
        expect(loadsOf(10)).toBe(1);
    });

    it('drops the answer of the task that was left', () => {
        const slow = new Subject<ReadIssueRelationDto[]>();
        load.mockImplementation((_, id) => (id === 10 ? slow : of([related(11, 21)])));
        store.open(PROJECT, 10);
        store.open(PROJECT, 11);
        slow.next([related(10, 20)]);

        expect(store.relations().map(r => r.to.idIssuePublic)).toEqual([21]);
    });

    it('forgets the relations of the previous task at once', () => {
        load.mockReturnValueOnce(of([related(10, 20), parentOf(10, 5)]));
        store.open(PROJECT, 10);
        load.mockReturnValue(new Subject());
        store.open(PROJECT, 11);

        expect(store.relations()).toEqual([]);
        expect(store.ancestors()).toEqual([]);
    });

    it('keeps what it shows when a reload fails and loads again on the next notice', () => {
        load.mockReturnValueOnce(of([related(10, 20)]));
        store.open(PROJECT, 10);
        load.mockReturnValueOnce(throwError(() => new Error('offline')));
        issue$.next({ payload: Fixtures.issue({ idIssuePublic: 20, idProject: PROJECT }) });
        vi.advanceTimersByTime(1000);
        expect(store.relations()).toHaveLength(1);

        load.mockReturnValueOnce(of([]));
        issue$.next({ payload: Fixtures.issue({ idIssuePublic: 20, idProject: PROJECT }) });
        vi.advanceTimersByTime(1000);
        expect(store.relations()).toEqual([]);
    });

    describe('with a parent, a grandparent and a related task', () => {
        beforeEach(() => {
            load.mockImplementation((_, id) =>
                of(
                    id === 10
                        ? [related(10, 20), parentOf(10, 5)]
                        : id === 5
                          ? [parentOf(5, 4)]
                          : []
                )
            );
            store.open(PROJECT, 10);
            load.mockClear();
        });

        it('puts the topmost ancestor first', () => {
            expect(store.ancestors().map(ref => ref.idIssuePublic)).toEqual([4, 5]);
        });

        it.each([10, 20, 5, 4])('reloads after a change of task #%i', id => {
            issue$.next({ payload: Fixtures.issue({ idIssuePublic: id, idProject: PROJECT }) });
            vi.advanceTimersByTime(1000);
            expect(loadsOf(10)).toBe(1);
        });

        it('reloads after a shown task is deleted', () => {
            issue$.next({
                action: NoticeAction.Delete,
                payload: Fixtures.issue({ idIssuePublic: 20, idProject: PROJECT })
            });
            vi.advanceTimersByTime(1000);
            expect(loadsOf(10)).toBe(1);
        });

        it.each([
            ['a task that is not shown', { idIssuePublic: 99, idProject: PROJECT }],
            ['a task of another project', { idIssuePublic: 10, idProject: 2 }]
        ])('ignores %s', (_, issue) => {
            issue$.next({ payload: Fixtures.issue(issue) });
            vi.advanceTimersByTime(1000);
            expect(load).not.toHaveBeenCalled();
        });

        it('ignores a relation of another project', () => {
            relation$.next({
                action: NoticeAction.Create,
                payload: [related(10, 30, { idProject: 2 })]
            });
            vi.advanceTimersByTime(1000);
            expect(load).not.toHaveBeenCalled();
            expect(store.relations()).toHaveLength(2);
        });

        it('shows a new relation at once and loads several changes together', () => {
            relation$.next({
                action: NoticeAction.Create,
                payload: [
                    related(10, 30),
                    related(10, 30, { direction: IssueRelationDirection.Inbound })
                ]
            });
            relation$.next({ action: NoticeAction.Create, payload: [related(10, 31)] });
            issue$.next({ payload: Fixtures.issue({ idIssuePublic: 10, idProject: PROJECT }) });

            expect(store.relations().map(r => r.to.idIssuePublic)).toEqual([20, 10, 30, 31]);
            vi.advanceTimersByTime(1000);
            expect(loadsOf(10)).toBe(1);
        });

        it('takes a removed relation away at once', () => {
            relation$.next({ action: NoticeAction.Delete, payload: [related(10, 20)] });
            expect(store.relations().map(r => r.from.idIssuePublic)).toEqual([5]);
        });

        it('does not count a repeated notice twice', () => {
            relation$.next({ action: NoticeAction.Create, payload: [related(10, 20)] });
            expect(store.relations()).toHaveLength(2);
        });
    });

    it('stops the path of ancestors when a task repeats', () => {
        load.mockImplementation((_, id) => of([parentOf(id, id === 10 ? 11 : 10)]));
        store.open(PROJECT, 10);
        expect(store.ancestors().map(ref => ref.idIssuePublic)).toEqual([11]);
    });

    it('reads at most ten levels of ancestors', () => {
        load.mockImplementation((_, id) => of([parentOf(id, id + 1)]));
        store.open(PROJECT, 100);
        expect(store.ancestors()).toHaveLength(10);
        expect(store.ancestors().at(-1)?.idIssuePublic).toBe(101);
    });
});
