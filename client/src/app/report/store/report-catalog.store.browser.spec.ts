import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { ReportFixture } from 'src/testing/report.fixture';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportApi } from '../api/report.api.service';
import { ReportCatalogStore } from './report-catalog.store';

describe('ReportCatalogStore', () => {
    const api = { loadCatalog$: vi.fn() };
    let store: ReportCatalogStore;

    beforeEach(() => {
        vi.resetAllMocks();
        api.loadCatalog$.mockReturnValue(of(ReportFixture.catalog));
        TestBed.configureTestingModule({ providers: [{ provide: ReportApi, useValue: api }] });
        store = TestBed.inject(ReportCatalogStore);
    });

    it('asks the server only once', () => {
        const seen = vi.fn();
        store.load$().subscribe(seen);
        store.load$().subscribe(seen);

        expect(api.loadCatalog$).toHaveBeenCalledTimes(1);
        expect(seen.mock.calls).toEqual([[ReportFixture.catalog], [ReportFixture.catalog]]);
    });

    it('asks again after a failure', () => {
        api.loadCatalog$.mockReturnValueOnce(throwError(() => new Error('offline')));
        const onError = vi.fn();
        const seen = vi.fn();
        store.load$().subscribe({ error: onError });
        store.load$().subscribe(seen);

        expect(onError).toHaveBeenCalledTimes(1);
        expect(seen).toHaveBeenCalledWith(ReportFixture.catalog);
    });
});
