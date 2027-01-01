import { TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { ProjectStateComponent } from './project-state.component';
import { StateApi } from '../../api/state.api.service';
import { StateStore } from '../../store/state.store';
import { Project } from '../../../project/model/project.model';
import { WindowService } from '../../../shared/window/window.service';
import { page } from 'vitest/browser';
import { StateModule } from '../../state.module';
import {
    dragRow,
    isShown,
    overflowing,
    tableRows,
    textLines,
    widthsAfterCancel
} from 'src/testing/layout';
import { smallTargets } from 'src/testing/touch';
import en from 'src/assets/i18n/en.json';
import 'src/styles.scss';
import 'src/tailwind.css';

/**
 * Behavioural guard for the p-table → CDK row-reorder migration (R9): CDK's
 * cdkDropListDropped does NOT mutate the array (unlike PrimeNG onRowReorder), so
 * the handler must reorder a copy + set the signal before reading currentIndex.
 * A regression here silently persists the wrong orderRank.
 */
describe('ProjectStateComponent reorder (browser)', () => {
    const state = (id: number, rank: number) => ({
        idState: id,
        idProject: 10,
        name: `S${id}`,
        start: false,
        final: false,
        protected: false,
        orderRank: rank
    });

    let stateApi: { load$: any; update$: any; delete$: any; usage$: any };

    function setup() {
        stateApi = {
            load$: vi.fn().mockReturnValue(of([state(1, 1), state(2, 2), state(3, 3)])),
            update$: vi.fn().mockImplementation(moved => of(moved)),
            delete$: vi.fn().mockReturnValue(of(null)),
            usage$: vi
                .fn()
                .mockReturnValue(of({ issues: 0, isProjectDefault: false, agentPhases: 0 }))
        };

        TestBed.configureTestingModule({
            declarations: [ProjectStateComponent],
            imports: [ReactiveFormsModule, TranslateModule.forRoot()],
            providers: [
                { provide: StateApi, useValue: stateApi },
                { provide: StateStore, useValue: { load: vi.fn() } }
            ]
        });
        TestBed.overrideComponent(ProjectStateComponent, {
            set: { template: '', providers: [{ provide: WindowService, useValue: {} }] }
        });
        const fixture = TestBed.createComponent(ProjectStateComponent);
        fixture.componentRef.setInput('project', {
            idProject: 10,
            name: 'P',
            idStateDefault: null
        });
        fixture.detectChanges();
        return fixture;
    }

    it('moves the row to its new index and persists the moved row with the new rank', () => {
        const fixture = setup();
        const component = fixture.componentInstance as any;

        // drag row 0 (S1) down to index 2
        component.onReorder({ previousIndex: 0, currentIndex: 2 });

        const order = component.states().map((s: any) => s.idState);
        expect(order).toEqual([2, 3, 1]);

        // the moved row (S1) is now at index 2 → orderRank 3, and it (not some
        // stale item) is what gets persisted.
        const persisted = stateApi.update$.mock.calls[0][0];
        expect(persisted.idState).toBe(1);
        expect(persisted.orderRank).toBe(3);
    });
});

describe('ProjectStateComponent delete flow (browser)', () => {
    const state = (id: number, rank: number) => ({
        idState: id,
        idProject: 10,
        name: `S${id}`,
        start: false,
        final: false,
        protected: false,
        orderRank: rank
    });

    let stateApi: { load$: any; update$: any; delete$: any; usage$: any };
    let stateStore: { load: any };

    function setup(usage = { issues: 0, isProjectDefault: false, agentPhases: 0 }) {
        stateApi = {
            load$: vi.fn().mockReturnValue(of([state(1, 1), state(2, 2), state(3, 3)])),
            update$: vi.fn().mockReturnValue(of(null)),
            delete$: vi.fn().mockReturnValue(of(undefined)),
            usage$: vi.fn().mockReturnValue(of(usage))
        };
        stateStore = { load: vi.fn() };

        TestBed.configureTestingModule({
            declarations: [ProjectStateComponent],
            imports: [ReactiveFormsModule, TranslateModule.forRoot()],
            providers: [
                { provide: StateApi, useValue: stateApi },
                { provide: StateStore, useValue: stateStore }
            ]
        });
        TestBed.overrideComponent(ProjectStateComponent, {
            set: { template: '', providers: [{ provide: WindowService, useValue: {} }] }
        });
        const fixture = TestBed.createComponent(ProjectStateComponent);
        const input: Project = {
            idProject: 10,
            name: 'P',
            color: '#000',
            idStateDefault: 2
        };
        fixture.componentRef.setInput('project', input);
        fixture.detectChanges();
        return { fixture, input };
    }

    it('fetches usage then opens the dialog', () => {
        const { fixture } = setup({ issues: 3, isProjectDefault: false, agentPhases: 0 });
        const component = fixture.componentInstance as any;

        component.onDeleteState(state(1, 1));

        expect(stateApi.usage$).toHaveBeenCalledWith(10, 1);
        expect(component.isDeleteDialogVisible()).toBe(true);
        expect(component.hasDeleteUsage()).toBe(true);
    });

    it('sends the migration choice and closes the dialog on success', () => {
        const { fixture } = setup({ issues: 3, isProjectDefault: false, agentPhases: 0 });
        const component = fixture.componentInstance as any;

        component.onDeleteState(state(1, 1));
        component.onConfirmDelete({ migrateTo: 2 });

        expect(stateApi.delete$).toHaveBeenCalledWith(10, 1, { migrateTo: 2 });
        expect(component.isDeleting()).toBe(false);
        expect(component.isDeleteDialogVisible()).toBe(false);
        expect(component.states().map((s: any) => s.idState)).toEqual([2, 3]);
        expect(stateStore.load).toHaveBeenCalled();
    });

    it('keeps the dialog open and stops loading on error', () => {
        const { fixture } = setup({ issues: 3, isProjectDefault: false, agentPhases: 0 });
        const component = fixture.componentInstance as any;
        stateApi.delete$ = vi.fn().mockReturnValue(throwError(() => new Error('boom')));

        component.onDeleteState(state(1, 1));
        component.onConfirmDelete({ migrateTo: 2 });

        expect(component.isDeleting()).toBe(false);
        expect(component.isDeleteDialogVisible()).toBe(true);
    });

    it('sends a bare delete (no intent) when there is zero usage', () => {
        const { fixture } = setup({ issues: 0, isProjectDefault: false, agentPhases: 0 });
        const component = fixture.componentInstance as any;

        component.onDeleteState(state(1, 1));
        component.onConfirmDelete({ migrateTo: null });

        expect(stateApi.delete$).toHaveBeenCalledWith(10, 1, undefined);
    });

    it('emits the migrated default without touching the input project', () => {
        const { fixture, input } = setup({ issues: 0, isProjectDefault: true, agentPhases: 0 });
        const component = fixture.componentInstance as any;
        const migrated: Project[] = [];
        component.defaultMigrated.subscribe((project: Project) => migrated.push(project));

        component.onDeleteState(state(2, 2));
        component.onConfirmDelete({ migrateTo: 3 });

        expect(migrated).toEqual([{ idProject: 10, name: 'P', color: '#000', idStateDefault: 3 }]);
        expect(input.idStateDefault).toBe(2);
        expect(component.form.value.idStateDefault).toBe(3);
    });

    it('does not emit a migration when the deleted state was not the default', () => {
        const { fixture } = setup({ issues: 0, isProjectDefault: false, agentPhases: 0 });
        const component = fixture.componentInstance as any;
        const migrated: Project[] = [];
        component.defaultMigrated.subscribe((project: Project) => migrated.push(project));

        component.onDeleteState(state(1, 1));
        component.onConfirmDelete({ migrateTo: 3 });

        expect(migrated).toEqual([]);
    });

    it('emits the changed default on save without touching the input project', () => {
        const { fixture, input } = setup();
        const component = fixture.componentInstance as any;
        const saved: Project[] = [];
        component.save.subscribe((project: Project) => saved.push(project));

        component.form.controls.idStateDefault.setValue(3);

        expect(saved).toEqual([{ idProject: 10, name: 'P', color: '#000', idStateDefault: 3 }]);
        expect(saved[0]).not.toBe(input);
        expect(input.idStateDefault).toBe(2);
    });
});

describe('ProjectStateComponent new id after a change (browser)', () => {
    const state = (id: number, rank: number) => ({
        idState: id,
        idProject: 10,
        name: `S${id}`,
        protected: false,
        orderRank: rank,
        start: false,
        final: false
    });

    let stateApi: { load$: any; update$: any };
    let stateStore: { load: any };
    let sWindow: { open: any };

    function setup() {
        stateApi = {
            load$: vi.fn().mockReturnValue(of([state(1, 1), state(2, 2), state(3, 3)])),
            update$: vi.fn()
        };
        stateStore = { load: vi.fn() };
        sWindow = { open: vi.fn() };
        TestBed.configureTestingModule({
            declarations: [ProjectStateComponent],
            imports: [ReactiveFormsModule, TranslateModule.forRoot()],
            providers: [
                { provide: StateApi, useValue: stateApi },
                { provide: StateStore, useValue: stateStore }
            ]
        });
        TestBed.overrideComponent(ProjectStateComponent, {
            set: { template: '', providers: [{ provide: WindowService, useValue: sWindow }] }
        });
        const fixture = TestBed.createComponent(ProjectStateComponent);
        fixture.componentRef.setInput('project', {
            idProject: 10,
            name: 'P',
            color: '#000',
            idStateDefault: 2
        });
        fixture.detectChanges();
        const component = fixture.componentInstance as any;
        const migrated: Project[] = [];
        const saved: Project[] = [];
        component.defaultMigrated.subscribe((project: Project) => migrated.push(project));
        component.save.subscribe((project: Project) => saved.push(project));
        const ids = () => component.states().map((s: any) => s.idState);
        return { component, migrated, saved, ids };
    }

    it('takes over the new id of the edited project default', () => {
        const { component, migrated, saved, ids } = setup();
        sWindow.open.mockReturnValue({ onClose: of(state(9, 2)) });

        component.onEditState(component.states()[1]);

        expect(ids()).toEqual([1, 9, 3]);
        expect(stateStore.load).toHaveBeenCalledTimes(1);
        expect(migrated).toEqual([{ idProject: 10, name: 'P', color: '#000', idStateDefault: 9 }]);
        expect(component.form.value.idStateDefault).toBe(9);
        expect(saved).toEqual([]);
    });

    it('takes over the new id of the moved project default', () => {
        const { component, migrated, saved, ids } = setup();
        stateApi.update$.mockReturnValue(of(state(9, 3)));

        component.onReorder({ previousIndex: 1, currentIndex: 2 });

        expect(ids()).toEqual([1, 3, 9]);
        expect(stateStore.load).toHaveBeenCalledTimes(1);
        expect(migrated.map(project => project.idStateDefault)).toEqual([9]);
        expect(component.form.value.idStateDefault).toBe(9);
        expect(saved).toEqual([]);
    });

    it('leaves the project default alone when another state gets a new id', () => {
        const { component, migrated, ids } = setup();
        sWindow.open.mockReturnValue({ onClose: of(state(9, 1)) });

        component.onEditState(component.states()[0]);

        expect(ids()).toEqual([9, 2, 3]);
        expect(migrated).toEqual([]);
        expect(component.form.value.idStateDefault).toBe(2);
    });

    it('leaves the project default alone when its id stays', () => {
        const { component, migrated } = setup();
        sWindow.open.mockReturnValue({ onClose: of(state(2, 2)) });

        component.onEditState(component.states()[1]);

        expect(migrated).toEqual([]);
    });
});

describe('ProjectStateComponent layout (browser)', () => {
    const LONG =
        'Waiting for the customer and for an_unbreakable_identifier_of_the_external_system';
    const state = (id: number, name: string, start: boolean, final: boolean) => ({
        idState: id,
        idProject: 10,
        name,
        start,
        final,
        protected: false,
        orderRank: id
    });

    async function render(width: number): Promise<HTMLElement> {
        await page.viewport(width, 844);
        TestBed.configureTestingModule({
            imports: [StateModule, TranslateModule.forRoot()],
            providers: [
                {
                    provide: StateApi,
                    useValue: {
                        load$: () =>
                            of([
                                state(1, 'Open', true, false),
                                state(2, LONG, false, false),
                                state(3, 'Done', false, true)
                            ])
                    }
                },
                { provide: StateStore, useValue: { load: vi.fn() } }
            ]
        });
        TestBed.inject(TranslateService).setTranslation('en', en);
        TestBed.inject(TranslateService).use('en');
        const fixture = TestBed.createComponent(ProjectStateComponent);
        fixture.componentRef.setInput('project', { idProject: 10, name: 'P', idStateDefault: 1 });
        fixture.detectChanges();
        await fixture.whenStable();
        return fixture.nativeElement;
    }

    afterEach(() => page.viewport(1280, 800));

    it.each([320, 390, 768])('shows the states as list rows at %ipx', async width => {
        const root = await render(width);

        expect(overflowing(root)).toEqual([]);
        expect(isShown(root.querySelector('thead'))).toBe(false);
        expect(smallTargets(root, 44)).toEqual([]);
        expect(smallTargets(root, 44, '.drag-handle, .ui-select-trigger')).toEqual([]);
        expect(tableRows(root).map(textLines)).toEqual([
            ['Open', 'Start state'],
            [LONG],
            ['Done', 'End state']
        ]);
    });

    it('keeps the table on a desktop', async () => {
        const root = await render(1280);

        expect(isShown(root.querySelector('thead'))).toBe(true);
        expect(Array.from(tableRows(root)[0].children).every(isShown)).toBe(true);
        expect(tableRows(root)[0].innerText.trim()).toBe('Open');
    });

    it('drags the list row as it looks in the list', async () => {
        const root = await render(390);
        const { preview, drop } = dragRow(tableRows(root)[0]);

        expect(getComputedStyle(preview).display).toBe('flex');
        expect(Array.from(preview.children).map(isShown)).toEqual(
            Array.from(tableRows(root)[1].children).map(isShown)
        );
        drop();
    });

    it('drags a desktop row in the body', async () => {
        const root = await render(1280);
        const { preview, drop } = dragRow(tableRows(root)[0]);

        expect(preview.parentElement).toBe(document.body);
        drop();
    });

    it('releases the cell widths when a scroll takes the touch over', async () => {
        const root = await render(390);

        expect(widthsAfterCancel(tableRows(root)[0])).toEqual([]);
    });

    it('names the row in its buttons', async () => {
        const root = await render(1280);
        const buttons = Array.from(tableRows(root)[2].querySelectorAll('button'));

        expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual([
            'Edit Done',
            'Delete Done'
        ]);
    });

    it('gives the default picker the full width on a phone and enough of it on a desktop', async () => {
        const phone = await render(390);
        expect(phone.querySelector('.ui-select-trigger')!.clientWidth).toBeGreaterThan(330);

        TestBed.resetTestingModule();
        const desktop = await render(1280);
        const field = desktop.querySelector<HTMLElement>('.default-picker')!;
        expect(field.offsetWidth).toBeGreaterThanOrEqual(256);
        expect(field.offsetWidth).toBeLessThan(400);
    });
});
