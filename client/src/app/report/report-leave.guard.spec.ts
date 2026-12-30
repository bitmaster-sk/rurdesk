import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ReportLeaveGuard } from './report-leave.guard';

vi.mock('./pages/report/report.page', () => ({ ReportPage: class {} }));

describe('ReportLeaveGuard', () => {
    it('leaves the decision to the page', () => {
        const answer = of(false);
        const page = { confirmLeave$: () => answer };
        const state: unknown = undefined;
        const decide = ReportLeaveGuard.canDeactivate as (...args: unknown[]) => unknown;
        expect(decide(page, state, state, state)).toBe(answer);
    });
});
