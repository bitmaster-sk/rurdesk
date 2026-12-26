import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { NEVER, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { IssueRelationApi } from 'src/app/issue/api/issue-relation.api.service';
import { IssueApi } from 'src/app/issue/api/issue.api.service';
import { GanttSummaryDialogComponent } from 'src/app/issue/components/issue-gantt/components/gantt-summary-dialog/gantt-summary-dialog';
import { RelationFieldsComponent } from 'src/app/issue/components/relation-fields/relation-fields.component';
import { IssueRelationDirection } from 'src/app/issue/constants/issue-relation-direction.enum';
import { IssueRelationSubType } from 'src/app/issue/constants/issue-relation-subtype.enum';
import { IssueRelationType } from 'src/app/issue/constants/issue-relation-type.enum';
import { RelationKind } from 'src/app/issue/constants/relation-kind.enum';
import { ReadIssueRelationDto } from 'src/app/issue/model/issue-relation.model';
import { Issue } from 'src/app/issue/model/issue.model';
import { IssueRelationLinkService } from 'src/app/issue/service/issue-relation-link.service';
import { IssueRelationStore } from 'src/app/issue/store/issue-relation.store';
import { SecDurationPipe } from 'src/app/shared/duration/sec-duration.pipe';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { Fixtures } from 'src/testing/fixtures';
import { StateBadgeStub, TablerIconStub } from 'src/testing/stubs';
import { RelationDialogComponent } from './relation-dialog.component';
import 'src/tailwind.css';
import 'src/styles.scss';

const OPEN = Fixtures.issue({ idIssue: 100, idIssuePublic: 10, idProject: 1, title: 'Open' });

describe('RelationDialogComponent', () => {
    const relations = signal<ReadIssueRelationDto[]>([]);
    const loadPage$ = vi.fn();
    const loadForIssue$ = vi.fn();
    const link$ = vi.fn();
    const closed = vi.fn();
    const newRequested = vi.fn();
    let fixture: ComponentFixture<RelationDialogComponent>;

    const task = (idIssuePublic: number, overrides: Partial<Issue> = {}): Issue =>
        Fixtures.issue({
            idIssue: idIssuePublic * 10,
            idIssuePublic,
            title: `Task ${idIssuePublic}`,
            ...overrides
        });
    const parentOf = (child: number, parent: number, idIssueRelation = 70): ReadIssueRelationDto =>
        Fixtures.relation({
            idIssueRelation,
            relationType: IssueRelationType.Hierarchy,
            direction: IssueRelationDirection.Inbound,
            from: Fixtures.relationRef({ idIssuePublic: parent }),
            to: Fixtures.relationRef({ idIssuePublic: child })
        });

    const create = (inputs: Record<string, unknown> = {}): void => {
        fixture = TestBed.createComponent(RelationDialogComponent);
        Object.entries({ issue: OPEN, canCreate: true, ...inputs }).forEach(([name, value]) =>
            fixture.componentRef.setInput(name, value)
        );
        fixture.componentInstance.closed.subscribe(closed);
        fixture.componentInstance.newRequested.subscribe(newRequested);
        fixture.detectChanges();
    };
    const query = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
    const hits = () => [
        ...document.querySelectorAll<HTMLButtonElement>('[data-testid="relation-hit"]')
    ];
    const hit = (id: number) =>
        hits().find(element => element.textContent?.includes(`#${id}`)) as HTMLButtonElement;
    const save = () => query<HTMLButtonElement>('[data-testid="relation-save"] button');
    const error = () =>
        document.querySelector('[data-testid="relation-error"]')?.textContent?.trim();
    const click = (element: HTMLElement) => {
        element.click();
        fixture.detectChanges();
    };
    const choose = (selectId: string, label: string) => {
        click(query(`#${selectId}`));
        const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
            element => element.textContent?.trim() === label
        );
        click(option!);
    };
    const type = (selector: string, value: string) => {
        const field = query<HTMLInputElement>(selector);
        field.value = value;
        field.dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };
    const linked = () => link$.mock.calls[0]?.[0] as Record<string, unknown>;

    beforeEach(() => {
        relations.set([]);
        [closed, newRequested].forEach(spy => spy.mockReset());
        loadPage$.mockReset().mockReturnValue(of({ items: [task(10), task(20), task(30)] }));
        loadForIssue$.mockReset().mockReturnValue(of([]));
        link$.mockReset().mockReturnValue(of(undefined));
        TestBed.configureTestingModule({
            declarations: [
                RelationDialogComponent,
                RelationFieldsComponent,
                GanttSummaryDialogComponent,
                SecDurationPipe
            ],
            imports: [
                UiModule,
                FormsModule,
                TranslateModule.forRoot(),
                TablerIconStub,
                StateBadgeStub
            ],
            providers: [
                { provide: IssueApi, useValue: { loadPage$ } },
                { provide: IssueRelationApi, useValue: { loadForIssue$ } },
                { provide: IssueRelationLinkService, useValue: { link$ } },
                { provide: IssueRelationStore, useValue: { relations } }
            ]
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    afterEach(async () => {
        fixture.destroy();
        vi.useRealTimers();
        await page.viewport(1280, 720);
    });

    describe('search', () => {
        it('offers tasks of the project without the open one', () => {
            create();
            expect(loadPage$.mock.calls[0][0]).toMatchObject({ idProject: 1 });
            expect(hits().map(element => element.textContent)).toEqual([
                expect.stringContaining('#20'),
                expect.stringContaining('#30')
            ]);
        });

        it('waits until typing stops', () => {
            vi.useFakeTimers();
            create();
            loadPage$.mockClear();
            type('#relation-search', 'inv');
            type('#relation-search', 'invoice');
            expect(loadPage$).not.toHaveBeenCalled();

            vi.advanceTimersByTime(1000);
            expect(loadPage$).toHaveBeenCalledOnce();
            expect(loadPage$.mock.calls[0][0]).toMatchObject({ title: 'invoice' });
        });

        it('finds a number among the numbers and the titles, the number first', () => {
            vi.useFakeTimers();
            create();
            loadPage$.mockImplementation((filter: { idsIssuePublic?: number[] }) =>
                of({
                    items: filter.idsIssuePublic ? [task(305)] : [task(8, { title: 'Error 305' })]
                })
            );
            type('#relation-search', '#305');
            vi.advanceTimersByTime(1000);
            fixture.detectChanges();

            expect(hits().map(element => element.textContent)).toEqual([
                expect.stringContaining('#305'),
                expect.stringContaining('#8')
            ]);
        });

        it('says when there is nothing and stays usable after a failed search', () => {
            vi.useFakeTimers();
            create();
            loadPage$.mockReturnValueOnce(throwError(() => new Error('500')));
            type('#relation-search', 'a');
            vi.advanceTimersByTime(1000);
            fixture.detectChanges();
            expect(query('.ui-dialog').textContent).toContain('No task found.');

            type('#relation-search', 'ab');
            vi.advanceTimersByTime(1000);
            fixture.detectChanges();
            expect(hits()).toHaveLength(2);
        });

        it('does not let a task be linked the same way twice', () => {
            relations.set([
                Fixtures.relation({
                    from: Fixtures.relationRef({ idIssuePublic: 10 }),
                    to: Fixtures.relationRef({ idIssuePublic: 20 })
                })
            ]);
            create();
            expect(hit(20).disabled).toBe(true);
            expect(hit(30).disabled).toBe(false);

            choose('relation-kind', 'duplicates');
            expect(hit(20).disabled).toBe(false);
        });
    });

    it('links the chosen task and closes', () => {
        create();
        expect(save().disabled).toBe(true);
        click(hit(20));
        expect(hit(20).getAttribute('aria-selected')).toBe('true');
        click(save());

        expect(linked()).toMatchObject({
            idProject: 1,
            idOpen: 10,
            idOther: 20,
            kind: RelationKind.RelatesTo
        });
        expect(closed).toHaveBeenCalledOnce();
    });

    it('saves once for two clicks', () => {
        link$.mockReturnValue(NEVER);
        create();
        click(hit(20));
        const button = save();
        button.click();
        button.click();
        expect(link$).toHaveBeenCalledOnce();
    });

    it.each([
        ['is scheduled by', RelationKind.ScheduledBy],
        ['schedules', RelationKind.Schedules]
    ])('sends the link and the lag when the task %s another', (label, kind) => {
        create();
        choose('relation-kind', label);
        choose('relation-link', 'start → start');
        type('#relation-lag', '2d 4h');
        click(hit(20));
        click(save());
        expect(linked()).toMatchObject({
            idOther: 20,
            kind,
            subType: IssueRelationSubType.StartToStart,
            lagMinutes: 3120
        });
    });

    it('does not save a lag it cannot read', () => {
        create();
        choose('relation-kind', 'schedules');
        click(hit(20));
        type('#relation-lag', 'soon');
        expect(save().disabled).toBe(true);
        expect(query('.ui-dialog').textContent).toContain('Write the lag as');
    });

    it('can be saved again after a failure', () => {
        link$.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
        create();
        click(hit(20));
        click(save());
        expect(error()).toContain('Try again');
        expect(save().disabled).toBe(false);

        click(save());
        expect(link$).toHaveBeenCalledTimes(2);
        expect(closed).toHaveBeenCalledOnce();
    });

    it('does not replace a parent the subtask got in the meantime', () => {
        link$.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 409 })));
        create({ initialKind: RelationKind.Child });
        click(hit(20));
        click(save());
        loadForIssue$.mockReturnValue(of([parentOf(20, 7)]));
        click(save());

        expect(link$).toHaveBeenCalledOnce();
        expect(error()).toContain('#20 already has a parent, #7.');
        expect(save().disabled).toBe(true);
    });

    it('refuses a subtask that has another parent and says which', () => {
        loadForIssue$.mockReturnValue(of([parentOf(20, 7)]));
        create({ initialKind: RelationKind.Child });
        click(hit(20));

        expect(loadForIssue$).toHaveBeenCalledWith(1, 20);
        expect(error()).toContain('#20 already has a parent, #7.');
        expect(save().disabled).toBe(true);

        choose('relation-kind', 'relates to');
        expect(error()).toBeUndefined();
        expect(save().disabled).toBe(false);
    });

    it('waits for the parent of a subtask before it can be saved', () => {
        loadForIssue$.mockReturnValue(NEVER);
        create({ initialKind: RelationKind.Child });
        click(hit(20));
        expect(save().disabled).toBe(true);
    });

    it.each([
        ['error.relation_cycle', 422, 'would form a loop'],
        ['error.conflict', 409, '#20 is already linked this way.']
    ])('explains why the server refused with %s', (translateKey, status, text) => {
        link$.mockReturnValue(
            throwError(() => new HttpErrorResponse({ status, error: { translateKey } }))
        );
        create({ initialKind: status === 422 ? RelationKind.Child : RelationKind.RelatesTo });
        click(hit(20));
        click(save());

        expect(error()).toContain(text);
        expect(closed).not.toHaveBeenCalled();
    });

    it('offers a parent only to a task without one', () => {
        relations.set([parentOf(10, 7)]);
        create();
        click(query('#relation-kind'));
        const labels = [...document.querySelectorAll('[role="option"]')].map(option =>
            option.textContent?.trim()
        );
        expect(labels).not.toContain('is a child of');
        expect(labels).toContain('is the parent of');
    });

    it('hands the kind over to the new-task dialog', () => {
        create();
        choose('relation-kind', 'schedules');
        const isNew = [...document.querySelectorAll<HTMLButtonElement>('ui-choice button')].find(
            button => button.textContent?.trim() === 'New task'
        )!;
        click(isNew);
        expect(newRequested).toHaveBeenCalledExactlyOnceWith(RelationKind.Schedules);
    });

    it('does not offer a new task to who cannot create one', () => {
        create({ canCreate: false });
        expect(document.querySelector('ui-choice')).toBeNull();
    });

    describe('when the parent has an estimate of its own', () => {
        const scheduled = task(20, { scheduledAt: new Date() });
        const summary = (action: string) =>
            query<HTMLButtonElement>(`[data-testid="gantt-summary-dialog-${action}"] button`);

        beforeEach(() => {
            loadPage$.mockReturnValue(of({ items: [scheduled, task(30)] }));
            create({ issue: { ...OPEN, estimated: 7200 }, initialKind: RelationKind.Child });
        });

        it('moves the estimate to a new subtask', () => {
            click(hit(20));
            click(save());
            expect(link$).not.toHaveBeenCalled();

            click(summary('move'));
            expect(linked()['remainingWork']).toMatchObject({
                title: `Open – ${en.ISSUE.GANTT.REMAINING_WORK}`
            });
        });

        it('drops the estimate', () => {
            click(hit(20));
            click(save());
            click(summary('discard'));
            expect(linked()['remainingWork']).toBeUndefined();
            expect(closed).toHaveBeenCalledOnce();
        });

        it('changes nothing after Cancel', () => {
            click(hit(20));
            click(save());
            click(summary('cancel'));
            expect(link$).not.toHaveBeenCalled();
            expect(closed).not.toHaveBeenCalled();
            expect(hit(20).getAttribute('aria-selected')).toBe('true');
        });

        it('does not ask for a subtask without a date', () => {
            click(hit(30));
            click(save());
            expect(linked()['remainingWork']).toBeUndefined();
            expect(link$).toHaveBeenCalledOnce();
        });
    });

    it('fits a phone', async () => {
        await page.viewport(390, 800);
        create();
        choose('relation-kind', 'schedules');
        const panel = query('.ui-dialog');
        expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth);
        [hit(20), save(), query('#relation-kind'), query('#relation-search')].forEach(target =>
            expect(target.getBoundingClientRect().height, target.outerHTML).toBeGreaterThanOrEqual(
                44
            )
        );
    });
});
