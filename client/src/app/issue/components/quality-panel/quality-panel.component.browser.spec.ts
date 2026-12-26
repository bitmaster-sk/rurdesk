import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { QualityApi } from '../../api/quality.api.service';
import { QualityReport } from '../../model/quality.model';
import { QualityPanelComponent } from './quality-panel.component';

const report = (score: number): QualityReport => ({
    score,
    dimensions: { clarity: 1, completeness: 1, actionability: 1, scope: 1, metadata: 1 },
    problems: [],
    suggestions: [{ type: 'rewrite_title', explanation: '', newValue: `Title ${score}` }],
    checkedAt: '',
    fromCache: true
});

describe('QualityPanelComponent on the way to another task', () => {
    let fixture: ComponentFixture<QualityPanelComponent>;
    let panel: QualityPanelComponent;
    const load$ = vi.fn<(idProject: number, idIssue: number) => Observable<QualityReport>>();
    const check$ = vi.fn<() => Observable<QualityReport>>();

    const show = (idIssue: number | null): void => {
        fixture.componentRef.setInput('idIssue', idIssue);
        fixture.detectChanges();
    };

    beforeEach(() => {
        load$.mockReset();
        check$.mockReset();
        TestBed.configureTestingModule({
            declarations: [QualityPanelComponent],
            providers: [{ provide: QualityApi, useValue: { load$, check$ } }]
        }).overrideComponent(QualityPanelComponent, { set: { template: '' } });
        fixture = TestBed.createComponent(QualityPanelComponent);
        panel = fixture.componentInstance;
        fixture.componentRef.setInput('idProject', 1);
        fixture.componentRef.setInput('title', 'Task');
    });

    it('shows the report of the task it is on', () => {
        load$.mockImplementation((_, idIssue) => of(report(idIssue)));
        show(10);
        panel.onDismissSuggestion(0);
        show(20);

        expect(panel.report()?.score).toBe(20);
        expect(panel.isSuggestionDismissed(0)).toBe(false);
    });

    it('drops the old report when the other task has none', () => {
        load$.mockReturnValueOnce(of(report(10)));
        load$.mockReturnValueOnce(throwError(() => ({ status: 404 })));
        show(10);
        show(20);

        expect(panel.report()).toBeNull();
        expect(panel.errorMessage()).toBeNull();
    });

    it('ignores a check of the old task that ends late', () => {
        const checked = new Subject<QualityReport>();
        load$.mockReturnValue(throwError(() => ({ status: 404 })));
        check$.mockReturnValue(checked);
        show(10);
        panel.onCheck();
        show(20);
        checked.next(report(10));

        expect(panel.isChecking()).toBe(false);
        expect(panel.report()).toBeNull();
    });
});
