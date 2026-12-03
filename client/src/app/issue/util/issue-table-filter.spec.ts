import { describe, expect, it } from 'vitest';
import { IssueState } from 'src/app/state/model/issue-state.model';
import { Fixtures } from 'src/testing/fixtures';
import { IssuesFilterParams } from '../components/filter/issue-filter.entity';
import { IssueTableFilter } from './issue-table-filter';

const state = (idState: number, final = false): IssueState =>
    Fixtures.state({ idState, final, name: `S${idState}` });

const states = [state(1), state(2), state(3, true)];

const defaults = (): IssuesFilterParams => ({ idsState: [1, 2], stateUnset: true });

describe('IssueTableFilter', () => {
    it('counts nothing for the default filter', () => {
        expect(IssueTableFilter.activeCount(defaults(), states)).toBe(0);
    });

    it('counts each field that narrows the list once', () => {
        const filter = {
            ...defaults(),
            title: ' login ',
            idsSeverity: [4, 5],
            idsTag: [7],
            updateAtWithin: '7d'
        };

        expect(IssueTableFilter.activeCount(filter, states)).toBe(4);
    });

    it('counts a state choice other than the open states', () => {
        const filter = { ...defaults(), idsState: [3] };

        expect(IssueTableFilter.activeCount(filter, states)).toBe(1);
    });

    it('does not count a field whose only setting is to include unset values', () => {
        const filter = {
            ...defaults(),
            idsState: [],
            tagUnset: true,
            title: '   '
        };

        expect(IssueTableFilter.activeCount(filter, states)).toBe(0);
    });
});
