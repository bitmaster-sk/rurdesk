import { Component, input, output, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterLink, provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { IssueRelationDirection } from 'src/app/issue/constants/issue-relation-direction.enum';
import { IssueRelationSubType } from 'src/app/issue/constants/issue-relation-subtype.enum';
import { IssueRelationType } from 'src/app/issue/constants/issue-relation-type.enum';
import { RelationKind } from 'src/app/issue/constants/relation-kind.enum';
import { IssueCreateRequest } from 'src/app/issue/entity/issue-create-request.entity';
import { ReadIssueRelationDto } from 'src/app/issue/model/issue-relation.model';
import { IssueCreateService } from 'src/app/issue/service/issue-create.service';
import { IssueRelationLinkService } from 'src/app/issue/service/issue-relation-link.service';
import { IssueRelationStore } from 'src/app/issue/store/issue-relation.store';
import { SecDurationPipe } from 'src/app/shared/duration/sec-duration.pipe';
import { IssueState } from 'src/app/state/model/issue-state.model';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { Fixtures } from 'src/testing/fixtures';
import { AvatarStub, StateBadgeStub, TablerIconStub } from 'src/testing/stubs';
import { IssueRelationsPanelComponent } from './issue-relations-panel.component';
import 'src/tailwind.css';
import 'src/styles.scss';

@Component({ selector: 'app-relation-dialog', template: '' })
class RelationDialogStub {
    public readonly issue = input<unknown>(null);
    public readonly states = input<unknown>(null);
    public readonly initialKind = input<unknown>(null);
    public readonly canCreate = input(false);
    public readonly newRequested = output<RelationKind>();
    public readonly closed = output<void>();
}

const OPEN = 10;
const DONE = 2;

describe('IssueRelationsPanelComponent', () => {
    const relations = signal<ReadIssueRelationDto[]>([]);
    const unlink$ = vi.fn();
    const openCreate = vi.fn();
    let fixture: ComponentFixture<IssueRelationsPanelComponent>;
    let host: HTMLElement;

    const states: IssueState[] = [
        Fixtures.state({ idState: 1, name: 'New', final: false }),
        Fixtures.state({ idState: DONE, name: 'Done', final: true })
    ];
    const own = Fixtures.relationRef({ idIssuePublic: OPEN });
    const child = (idIssuePublic: number, idState: number): ReadIssueRelationDto =>
        Fixtures.relation({
            idIssueRelation: idIssuePublic,
            relationType: IssueRelationType.Hierarchy,
            direction: IssueRelationDirection.Outbound,
            from: own,
            to: Fixtures.relationRef({ idIssuePublic, idState })
        });
    const parent = Fixtures.relation({
        idIssueRelation: 90,
        relationType: IssueRelationType.Hierarchy,
        direction: IssueRelationDirection.Inbound,
        from: Fixtures.relationRef({ idIssuePublic: 5, title: 'Release' }),
        to: own
    });
    const predecessor = Fixtures.relation({
        idIssueRelation: 91,
        relationType: IssueRelationType.Schedule,
        relationSubType: IssueRelationSubType.FinishToStart,
        lagMinutes: 1440,
        direction: IssueRelationDirection.Inbound,
        from: Fixtures.relationRef({ idIssuePublic: 6, idState: 1 }),
        to: own
    });

    const successor = Fixtures.relation({
        idIssueRelation: 92,
        relationType: IssueRelationType.Schedule,
        relationSubType: IssueRelationSubType.FinishToStart,
        direction: IssueRelationDirection.Outbound,
        from: own,
        to: Fixtures.relationRef({ idIssuePublic: 8, idState: 1 })
    });

    const create = (inputs: Record<string, unknown> = {}, isOpen = true): void => {
        fixture = TestBed.createComponent(IssueRelationsPanelComponent);
        const all = {
            issue: Fixtures.issue({ idIssuePublic: OPEN, idProject: 1 }),
            states,
            canEdit: true,
            canCreate: true,
            ...inputs
        };
        Object.entries(all).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
        fixture.detectChanges();
        host = fixture.nativeElement as HTMLElement;
        document.body.appendChild(host);
        if (isOpen) {
            clickIn(one('relations-header'));
        }
    };
    const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const pick = (label: string): void => {
        clickIn(one('relation-add'));
        menuItems()
            .find(item => item.textContent?.trim() === label)!
            .click();
        fixture.detectChanges();
    };
    const all = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
    const one = (id: string) => all(id)[0];
    const buttonNames = () =>
        [...host.querySelectorAll('button')].map(
            button => button.getAttribute('aria-label') ?? button.textContent?.trim()
        );
    const clickIn = (element: HTMLElement) => {
        (element.querySelector('button') ?? element).click();
        fixture.detectChanges();
    };

    beforeEach(() => {
        relations.set([]);
        unlink$.mockReset().mockReturnValue(of(undefined));
        openCreate.mockReset();
        TestBed.configureTestingModule({
            declarations: [IssueRelationsPanelComponent, SecDurationPipe],
            imports: [
                UiModule,
                RouterLink,
                TranslateModule.forRoot(),
                TablerIconStub,
                StateBadgeStub,
                AvatarStub,
                RelationDialogStub
            ],
            providers: [
                provideRouter([]),
                { provide: IssueRelationStore, useValue: { relations, hasLoaded: signal(true) } },
                { provide: IssueRelationLinkService, useValue: { unlink$ } },
                { provide: IssueCreateService, useValue: { open: openCreate } }
            ]
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    afterEach(async () => {
        fixture.destroy();
        await page.viewport(1280, 720);
    });

    it('shows each group with links to its tasks', () => {
        relations.set([successor, predecessor, child(20, 1), parent]);
        create();

        expect(all('relation-group').map(g => g.querySelector('h3')?.textContent?.trim())).toEqual([
            'Parent',
            'Children',
            'Scheduled by',
            'Schedules'
        ]);
        expect(all('relation-link').map(link => link.getAttribute('href'))).toEqual([
            '/project/1/issue/5',
            '/project/1/issue/20',
            '/project/1/issue/6',
            '/project/1/issue/8'
        ]);
        expect(one('relation-link').textContent).toContain('Release');
    });

    it('says how a scheduled task is linked', () => {
        relations.set([predecessor]);
        create();
        const text = one('relation-link').textContent;
        expect(text).toContain('finish → start');
        expect(text).toContain('+1d');
    });

    it('shows every group the same way, with the number of its tasks', () => {
        relations.set([parent, child(20, DONE), child(21, 1), successor]);
        create();
        expect(
            all('relation-group').map(group =>
                [...group.firstElementChild!.children].map(part => part.textContent?.trim())
            )
        ).toEqual([
            ['Parent', '1'],
            ['Children', '2'],
            ['Schedules', '1']
        ]);
    });

    it('is closed until a click and stays open on the way to another task', () => {
        relations.set([parent]);
        create({}, false);
        const header = one('relations-header');
        expect(header.getAttribute('aria-expanded')).toBe('false');
        expect(header.textContent).toContain('1');

        clickIn(header);
        relations.set([parent, child(20, 1)]);
        fixture.detectChanges();
        expect(header.getAttribute('aria-expanded')).toBe('true');

        fixture.componentRef.setInput('issue', Fixtures.issue({ idIssuePublic: 11 }));
        fixture.detectChanges();
        expect(header.getAttribute('aria-expanded')).toBe('true');
    });

    it('offers a new and an existing task from the head only', () => {
        create();
        expect(host.textContent).toContain('No relations');
        expect(buttonNames()).toEqual(['Add relation']);
        clickIn(one('relation-add'));
        expect(menuItems().map(item => item.textContent?.trim())).toEqual([
            'Create new task',
            'Add existing task'
        ]);
    });

    it('offers only what the user may do', () => {
        create({ canCreate: false });
        clickIn(one('relation-add'));
        expect(menuItems().map(item => item.textContent?.trim())).toEqual(['Add existing task']);
    });

    it('gives a reader the relations without any button', () => {
        relations.set([parent, child(20, 1)]);
        create({ canEdit: false, canCreate: false });
        expect(all('relation-link')).toHaveLength(2);
        expect(buttonNames()).toEqual([]);
    });

    it('tells a reader there is nothing', () => {
        create({ canEdit: false, canCreate: false });
        expect(host.textContent).toContain('No relations');
        expect(buttonNames()).toEqual([]);
    });

    it('names every button with the number of its task', () => {
        relations.set([parent, child(20, 1)]);
        create();
        expect(buttonNames()).toEqual([
            'Add relation',
            'Remove relation to #5',
            'Remove relation to #20'
        ]);
    });

    it('removes a relation and moves the focus to the head of the panel', () => {
        relations.set([child(20, 1)]);
        create();
        clickIn(one('relation-remove'));
        expect(unlink$).toHaveBeenCalledExactlyOnceWith(relations()[0], OPEN);
        expect(document.activeElement).toBe(one('relations-header'));
    });

    it('opens the dialog to add a relation', () => {
        relations.set([parent]);
        create();
        pick('Add existing task');
        const dialog = () =>
            fixture.debugElement.query(node => node.name === 'app-relation-dialog')
                ?.componentInstance as RelationDialogStub | undefined;
        expect(dialog()).toBeDefined();

        dialog()!.closed.emit();
        fixture.detectChanges();
        expect(dialog()).toBeUndefined();
    });

    it('opens the new-task dialog, a subtask unless changed', () => {
        create();
        pick('Create new task');
        expect(openCreate).toHaveBeenCalledOnce();
        expect(openCreate.mock.calls[0][0]).toMatchObject({
            idProject: 1,
            relation: { issue: { idIssuePublic: OPEN }, kind: RelationKind.Child }
        });
    });

    it('moves between an existing and a new task and keeps the relation', () => {
        create();
        const dialog = () =>
            fixture.debugElement.query(node => node.name === 'app-relation-dialog')
                ?.componentInstance as RelationDialogStub | undefined;
        pick('Add existing task');
        dialog()!.newRequested.emit(RelationKind.Schedules);
        fixture.detectChanges();
        expect(dialog()).toBeUndefined();

        const { relation } = openCreate.mock.calls[0][0] as IssueCreateRequest;
        expect(relation?.kind).toBe(RelationKind.Schedules);
        relation!.chooseExisting(RelationKind.ScheduledBy);
        fixture.detectChanges();
        expect(dialog()?.initialKind()).toBe(RelationKind.ScheduledBy);
    });

    it('is comfortable for a finger on a phone', async () => {
        await page.viewport(390, 800);
        relations.set([parent, child(20, 1), predecessor]);
        create();
        const targets = [
            one('relations-header'),
            ...all('relation-link'),
            ...host.querySelectorAll('button')
        ];
        targets.forEach(target =>
            expect(target.getBoundingClientRect().height, target.outerHTML).toBeGreaterThanOrEqual(
                44
            )
        );
        expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
    });

    it('lines the tasks up in columns on a phone', async () => {
        await page.viewport(390, 800);
        const longTitle = Fixtures.relation({
            ...parent,
            from: Fixtures.relationRef({ idIssuePublic: 5, title: 'A long title '.repeat(6) })
        });
        relations.set([longTitle, child(20, 1), predecessor]);
        create();
        const box = (element: Element) => element.getBoundingClientRect();
        const middle = (element: Element) => box(element).top + box(element).height / 2;
        const centre = (element: Element) => box(element).left + box(element).width / 2;

        const lefts = all('relation-link').flatMap(link =>
            ['.relations__name', '.relations__state'].map(
                part => box(link.querySelector(part)!).left
            )
        );
        lefts.forEach(left => expect(left).toBeCloseTo(lefts[0], 0));
        all('relation-link').forEach(link =>
            expect(middle(link.querySelector('.relations__who')!)).toBeCloseTo(middle(link), 0)
        );
        all('relation-link').forEach(link =>
            expect(box(link.querySelector('.relations__id')!).top).toBeCloseTo(
                box(link.querySelector('.relations__name')!).top,
                0
            )
        );
        all('relation-remove').forEach(remove =>
            expect(centre(remove)).toBeCloseTo(centre(one('relation-add')), 0)
        );
    });
});
