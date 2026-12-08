import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterLink, provideRouter } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { of } from 'rxjs';
import { page } from 'vitest/browser';
import { IssueTagsComponent } from 'src/app/shared/tag/issue-tags/issue-tags.component';
import { TagStore } from 'src/app/tag/store/tag.store';
import { UiModule } from 'src/app/ui/ui.module';
import { Fixtures } from 'src/testing/fixtures';
import {
    AvatarStub,
    IssueTypeBadgeStub,
    SeverityCircleStub,
    StateBadgeStub,
    TablerIconStub,
    TagChipStub
} from 'src/testing/stubs';
import { Issue } from '../../../../model/issue.model';
import { IssueSelectionStore } from '../../../../store/issue-selection.store';
import { IssueTableRow } from '../../entity/issue-table-row.entity';
import { IssuePhoneListComponent, IssueQuickActionsRequest } from './issue-phone-list.component';
// Buttons and badges are styled globally.
import 'src/styles.scss';

const tags = Array.from({ length: 5 }, (_, index) =>
    Fixtures.tag({ idTag: index + 1, name: `release-candidate-${index + 1}` })
);

const row = (over: Partial<Issue> = {}): IssueTableRow => ({
    issue: Fixtures.issue({
        idProject: 5,
        idIssuePublic: 279,
        title: 'Duplicate notifications after a bulk edit of many tasks at once in a project',
        updateAt: new Date(),
        idsTag: [1, 2, 3, 4, 5],
        ...over
    }),
    state: Fixtures.state({ name: 'In progress' }),
    severity: Fixtures.severity({ title: 'Critical', color: '#e11d48' }),
    issueType: Fixtures.issueType({ name: 'Bug' }),
    assigned: Fixtures.user({ name: 'Bartholomew Longname-Kowalczyk' }),
    relations: []
});

@Component({
    standalone: false,
    template: `
        <div [style.width.px]="width()" class="flex h-[600px] flex-col">
            <app-issue-phone-list
                [rows]="rows()"
                [total]="40"
                [isLoading]="false"
                [hasLoaded]="true"
                [canLoadMore]="true"
                [isSelecting]="isSelecting()"
                [isFiltered]="isFiltered()"
                (quickActions)="quickActions.push($event)"
                (toggled)="toggled.push($event)"
                (held)="held.push($event)"
                (resetFilter)="resets = resets + 1"
            />
        </div>
    `
})
class HostComponent {
    public readonly width = signal(390);
    public readonly rows = signal<IssueTableRow[]>([row(), row({ idIssuePublic: 280 })]);
    public readonly isSelecting = signal(false);
    public readonly isFiltered = signal(false);
    public readonly quickActions: IssueQuickActionsRequest[] = [];
    public readonly toggled: Issue[] = [];
    public readonly held: Issue[] = [];
    public resets = 0;
}

describe('IssuePhoneListComponent', () => {
    let host: HostComponent;
    let el: HTMLElement;
    let detect: () => void;

    beforeEach(async () => {
        await page.viewport(390, 844);
        TestBed.configureTestingModule({
            imports: [
                TranslateModule.forRoot(),
                UiModule,
                RouterLink,
                TablerIconStub,
                StateBadgeStub,
                SeverityCircleStub,
                IssueTypeBadgeStub,
                AvatarStub,
                TagChipStub
            ],
            declarations: [HostComponent, IssuePhoneListComponent, IssueTagsComponent],
            providers: [
                provideRouter([]),
                IssueSelectionStore,
                {
                    provide: TagStore,
                    useValue: { tagsMap$: of(new Map(tags.map(tag => [tag.idTag, tag]))) }
                }
            ]
        });
        const fixture = TestBed.createComponent(HostComponent);
        host = fixture.componentInstance;
        el = fixture.nativeElement;
        detect = () => fixture.detectChanges();
        detect();
    });

    afterEach(async () => {
        await page.viewport(1280, 800);
    });

    const rows = (): HTMLElement[] => [...el.querySelectorAll<HTMLElement>('.phone-row')];
    const link = (index = 0): HTMLAnchorElement =>
        rows()[index].querySelector<HTMLAnchorElement>('.phone-row__link')!;

    it('makes each task a link to its detail, named by its number and title', () => {
        expect(link().getAttribute('href')).toBe('/project/5/issue/279');
        expect(link().getAttribute('aria-label')).toContain('#279 Duplicate notifications');
    });

    it('shows the number, the title, the state and the assignee of a task', () => {
        const text = rows()[0].textContent;

        expect(text).toContain('#279');
        expect(text).toContain('Duplicate notifications');
        expect(text).toContain('In progress');
        expect(text).toContain('Bartholomew');
    });

    it('writes the number of a task bigger than the words beside it, so the badges do not dwarf it', () => {
        const size = (selector: string): number =>
            parseFloat(getComputedStyle(rows()[0].querySelector(selector)!).fontSize);

        expect(size('.phone-row__id')).toBeGreaterThan(size('.phone-row__severity'));
        expect(size('.phone-row__id')).toBeLessThanOrEqual(size('.phone-row__title'));
    });

    it('shows two tags and the count of the rest', () => {
        const chips = [...rows()[0].querySelectorAll('app-tag-chip')].map(chip =>
            chip.textContent.trim()
        );

        expect(chips).toEqual(['release-candidate-1', 'release-candidate-2', '+3']);
    });

    for (const width of [320, 390, 768]) {
        it(`does not scroll sideways at ${width} px`, () => {
            host.width.set(width);
            detect();
            const list = el.querySelector<HTMLElement>('.phone-list')!;

            expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth);
            rows().forEach(item => expect(item.scrollWidth).toBeLessThanOrEqual(width));
        });
    }

    it('gives the row buttons a 44 px touch target with a name', () => {
        const more = rows()[0].querySelector<HTMLElement>('.phone-row__more')!;
        const box = more.getBoundingClientRect();

        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(more.getAttribute('aria-label')).toBe('ISSUE.PHONE.QUICK_ACTIONS');
    });

    it('asks for the quick actions of a task from its button', () => {
        rows()[1].querySelector<HTMLElement>('.phone-row__more')!.click();

        expect(host.quickActions.map(request => request.issue.idIssuePublic)).toEqual([280]);
    });

    it('selects a task when it is held', async () => {
        const target = rows()[1].querySelector<HTMLElement>('.phone-row__title')!;
        target.dispatchEvent(
            new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'touch' })
        );

        await vi.waitFor(() => expect(host.held.map(issue => issue.idIssuePublic)).toEqual([280]));
    });

    it('does not select a task when the finger moves away to scroll', async () => {
        const item = rows()[0];
        item.dispatchEvent(
            new PointerEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 })
        );
        item.dispatchEvent(
            new PointerEvent('pointermove', { bubbles: true, clientX: 10, clientY: 60 })
        );
        await new Promise(resolve => setTimeout(resolve, 600));

        expect(host.held).toEqual([]);
    });

    it('toggles a task on a tap in selection mode instead of opening it', () => {
        host.isSelecting.set(true);
        detect();

        expect(link().hasAttribute('href')).toBe(false);
        link().click();

        expect(host.toggled.map(issue => issue.idIssuePublic)).toEqual([279]);
        expect(rows()[0].querySelector('.phone-row__more')).toBeNull();
    });

    it('offers to reset a filter that hides every task', () => {
        host.isFiltered.set(true);
        host.rows.set([]);
        detect();

        const empty = el.querySelector<HTMLElement>('[data-testid="issue-phone-empty"]')!;
        expect(empty.textContent).toContain('ISSUE.PHONE.EMPTY_FILTERED');
        empty.querySelector<HTMLElement>('button')!.click();

        expect(host.resets).toBe(1);
    });

    it('says there is no data when nothing is filtered', () => {
        host.rows.set([]);
        detect();

        const empty = el.querySelector<HTMLElement>('[data-testid="issue-phone-empty"]')!;
        expect(empty.textContent).toContain('NO_DATA');
        expect(empty.querySelector('button')).toBeNull();
    });
});
