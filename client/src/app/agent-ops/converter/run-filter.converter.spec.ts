import { convertToParamMap } from '@angular/router';
import { RunKind, RunState, RunView } from '../constants/run-list.enum';
import { RunFilter } from '../entity/run-filter.entity';
import { listedRun } from 'src/testing/agent-run-list.fixture';
import { RunFilterConverter } from './run-filter.converter';

const ALL: RunFilter = {
    view: RunView.Active,
    idUserAgent: null,
    idProject: null,
    state: null,
    kind: null
};

const toFilter = (params: Record<string, string>) =>
    RunFilterConverter.toFilter(convertToParamMap(params));

describe('RunFilterConverter', () => {
    it('reads the filter from the address and writes it back', () => {
        const params = {
            view: 'finished',
            agent: '5',
            project: '1',
            state: 'failed',
            kind: 'release_notes'
        };
        const filter = {
            view: RunView.Finished,
            idUserAgent: 5,
            idProject: 1,
            state: RunState.Failed,
            kind: RunKind.ReleaseNotes
        };
        expect(toFilter(params)).toEqual(filter);
        expect(RunFilterConverter.toParams(filter)).toEqual(params);
    });

    it('leaves the defaults out of the address', () => {
        expect(toFilter({})).toEqual(ALL);
        expect(RunFilterConverter.toParams(ALL)).toEqual({});
    });

    it.each<Record<string, string>>([
        { view: 'queued' },
        { agent: 'x' },
        { agent: '0' },
        { agent: '-5' },
        { agent: '1.5' },
        { agent: '99999999999999999999' },
        { project: '' },
        { state: 'done' },
        { state: 'constructor' },
        { kind: 'other' }
    ])('ignores the invalid value %o', params => {
        expect(toFilter(params)).toEqual(ALL);
    });

    it('offers the answered conversations among the finished runs only', () => {
        expect(toFilter({ view: 'finished', state: 'answered' }).state).toBe(RunState.Answered);
        expect(toFilter({ state: 'answered' }).state).toBeNull();
    });

    it('ignores a state of the other view', () => {
        expect(toFilter({ view: 'finished', state: 'waiting' }).state).toBeNull();
    });

    it.each<[Partial<RunFilter>, boolean]>([
        [{}, true],
        [{ view: RunView.Finished }, false],
        [{ idUserAgent: 5, idProject: 1, state: RunState.Waiting, kind: RunKind.Issue }, true],
        [{ idUserAgent: 6 }, false],
        [{ idProject: 2 }, false],
        [{ state: RunState.Working }, false],
        [{ kind: RunKind.Chat }, false]
    ])('compares a run with %o', (filter, isMatch) => {
        expect(RunFilterConverter.matches(listedRun(1), { ...ALL, ...filter })).toBe(isMatch);
    });

    it('tells whether anything but the view limits the list', () => {
        expect(RunFilterConverter.isLimited({ ...ALL, view: RunView.Finished })).toBe(false);
        expect(RunFilterConverter.isLimited({ ...ALL, idProject: 1 })).toBe(true);
    });
});
