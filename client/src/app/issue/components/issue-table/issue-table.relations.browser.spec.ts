import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Fixtures } from 'src/testing/fixtures';
import { createTableFixture } from './table-testbed.helper';

describe('IssueTableComponent.onRelationModeChange (TestBed)', () => {
    let comp: any;

    beforeEach(async () => {
        localStorage.clear();
        const result = await createTableFixture();
        comp = result.comp;
    });

    it('sets isRelationMode and persists it to localStorage', () => {
        comp.onRelationModeChange(true);
        expect(comp.isRelationMode()).toBe(true);
        expect(localStorage.getItem('issue-relation-mode')).toBe('true');
    });

    it('disabling clears expanded issue set', () => {
        comp.idsExtendedIssue.set(new Set([1, 2]));
        comp.onRelationModeChange(false);
        expect(comp.idsExtendedIssue().size).toBe(0);
    });

    it('enabling does not clear expanded set', () => {
        const existing = new Set([1, 2]);
        comp.idsExtendedIssue.set(existing);
        comp.onRelationModeChange(true);
        expect(comp.idsExtendedIssue()).toBe(existing);
    });
});

describe('IssueTableComponent.onAskLagChange (TestBed)', () => {
    let comp: any;

    beforeEach(async () => {
        localStorage.clear();
        const result = await createTableFixture();
        comp = result.comp;
    });

    it('sets isAskLag and persists to localStorage', () => {
        comp.onAskLagChange(false);
        expect(comp.isAskLag()).toBe(false);
        expect(localStorage.getItem('issue-relation-ask-lag')).toBe('false');
    });

    it('enabling persists "true"', () => {
        comp.isAskLag.set(false);
        comp.onAskLagChange(true);
        expect(comp.isAskLag()).toBe(true);
        expect(localStorage.getItem('issue-relation-ask-lag')).toBe('true');
    });
});

describe('IssueTableComponent.onToggleRelations (TestBed)', () => {
    let comp: any;
    let mocks: any;

    beforeEach(async () => {
        localStorage.clear();
        const result = await createTableFixture();
        comp = result.comp;
        mocks = result.mocks;
    });

    it('expands: adds to idsExtendedIssue and lazy-loads relations on first expand', () => {
        comp.relationsLoaded = new Set();
        comp.onToggleRelations(5);
        expect(mocks.issueTableServiceMock.loadRelationsFor).toHaveBeenCalledWith(10, 5);
    });

    it('collapse: removes from idsExtendedIssue, does not load relations', () => {
        mocks.issueTableServiceMock.loadRelationsFor.mockClear();
        comp.idsExtendedIssue.set(new Set([5]));
        comp.relationsLoaded = new Set();
        comp.onToggleRelations(5);
        expect(mocks.issueTableServiceMock.loadRelationsFor).not.toHaveBeenCalled();
    });

    it('re-expand: does not lazy-load again (already loaded)', () => {
        mocks.issueTableServiceMock.loadRelationsFor.mockClear();
        comp.relationsLoaded = new Set([5]);
        comp.onToggleRelations(5);
        expect(mocks.issueTableServiceMock.loadRelationsFor).not.toHaveBeenCalled();
    });
});

describe('IssueTableComponent.markPulsed (TestBed)', () => {
    let comp: any;

    beforeEach(async () => {
        localStorage.clear();
        vi.useFakeTimers();
        const result = await createTableFixture();
        comp = result.comp;
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('adds idIssuePublic to pulsedIds', () => {
        comp.markPulsed(42);
        expect(comp.pulsedIds().has(42)).toBe(true);
    });

    it('null idIssuePublic: no-op', () => {
        const before = comp.pulsedIds().size;
        comp.markPulsed(null);
        expect(comp.pulsedIds().size).toBe(before);
    });

    it('undefined idIssuePublic: no-op', () => {
        const before = comp.pulsedIds().size;
        comp.markPulsed(undefined);
        expect(comp.pulsedIds().size).toBe(before);
    });

    it('expires after 2500ms (removes from pulsedIds)', () => {
        comp.markPulsed(42);
        expect(comp.pulsedIds().has(42)).toBe(true);
        vi.advanceTimersByTime(2500);
        expect(comp.pulsedIds().has(42)).toBe(false);
    });

    it('already pulsing: calls restartRowPulse', () => {
        comp.pulsedIds.set(new Set([42]));
        const restartSpy = vi.spyOn(comp, 'restartRowPulse');
        comp.markPulsed(42);
        expect(restartSpy).toHaveBeenCalledWith(42);
    });

    it('not yet pulsing: does not call restartRowPulse', () => {
        comp.pulsedIds.set(new Set());
        const restartSpy = vi.spyOn(comp, 'restartRowPulse');
        comp.markPulsed(42);
        expect(restartSpy).not.toHaveBeenCalled();
    });

    it('clears previous timer for same id when re-pulsed', () => {
        const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
        const firstTimer = setTimeout(() => {}, 9999);
        comp.pulseTimers = new Map([[42, firstTimer]]);
        comp.pulsedIds.set(new Set([42]));
        comp.restartRowPulse = vi.fn();
        comp.markPulsed(42);
        expect(clearTimeoutSpy).toHaveBeenCalledWith(firstTimer);
        clearTimeoutSpy.mockRestore();
    });
});

describe('IssueTableComponent stored relation preferences (TestBed)', () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it('loads relation mode enabled when stored as "true"', async () => {
        localStorage.setItem('issue-relation-mode', 'true');
        const { comp } = await createTableFixture();
        expect(comp.isRelationMode()).toBe(true);
    });

    it('keeps relation mode off when nothing is stored', async () => {
        const { comp } = await createTableFixture();
        expect(comp.isRelationMode()).toBe(false);
    });

    it('loads ask-lag disabled when stored as "false"', async () => {
        localStorage.setItem('issue-relation-ask-lag', 'false');
        const { comp } = await createTableFixture();
        expect(comp.isAskLag()).toBe(false);
    });

    it('keeps ask-lag enabled when nothing is stored', async () => {
        const { comp } = await createTableFixture();
        expect(comp.isAskLag()).toBe(true);
    });

    it('keeps ask-lag enabled when an unrecognized value is stored', async () => {
        localStorage.setItem('issue-relation-ask-lag', 'nonsense');
        const { comp } = await createTableFixture();
        expect(comp.isAskLag()).toBe(true);
    });
});

describe('IssueTableComponent relation notices (TestBed)', () => {
    let comp: any;
    let mocks: any;

    const notice = (idProject: number) => ({ payload: [Fixtures.relation({ idProject })] });

    beforeEach(async () => {
        localStorage.clear();
        const result = await createTableFixture();
        comp = result.comp;
        mocks = result.mocks;
        comp.onToggleRelations(5);
        comp.onToggleRelations(6);
        comp.onToggleRelations(6);
        mocks.issueTableServiceMock.loadRelationsFor.mockClear();
        mocks.issueFilterStoreMock.refresh.mockClear();
        vi.useFakeTimers();
    });

    afterEach(() => vi.useRealTimers());

    it('refreshes the list once and then the expanded rows', () => {
        mocks.relationNotice$.next(notice(10));
        mocks.relationNotice$.next(notice(10));
        vi.advanceTimersByTime(1000);

        expect(mocks.issueFilterStoreMock.refresh).toHaveBeenCalledOnce();
        expect(mocks.issueTableServiceMock.loadRelationsFor).toHaveBeenCalledExactlyOnceWith(10, 5);
    });

    it('loads the relations of a collapsed row again when it is expanded', () => {
        mocks.relationNotice$.next(notice(10));
        vi.advanceTimersByTime(1000);
        mocks.issueTableServiceMock.loadRelationsFor.mockClear();
        comp.onToggleRelations(6);

        expect(mocks.issueTableServiceMock.loadRelationsFor).toHaveBeenCalledExactlyOnceWith(10, 6);
    });

    it('ignores the relations of another project', () => {
        mocks.relationNotice$.next(notice(11));
        vi.advanceTimersByTime(1000);

        expect(mocks.issueFilterStoreMock.refresh).not.toHaveBeenCalled();
        expect(mocks.issueTableServiceMock.loadRelationsFor).not.toHaveBeenCalled();
    });

    it('shows the current state of related tasks after a task changes', () => {
        mocks.issueNotice$.next({ payload: { idIssuePublic: 9, idProject: 10 } });
        vi.advanceTimersByTime(1000);

        expect(mocks.issueFilterStoreMock.refresh).toHaveBeenCalledOnce();
        expect(mocks.issueTableServiceMock.loadRelationsFor).toHaveBeenCalledExactlyOnceWith(10, 5);
    });

    it('does not ask for the relations of a deleted task', () => {
        mocks.issueNotice$.next({
            action: NoticeAction.Delete,
            payload: { idIssuePublic: 5, idProject: 10 }
        });
        vi.advanceTimersByTime(1000);

        expect(mocks.issueTableServiceMock.loadRelationsFor).not.toHaveBeenCalled();
    });
});
