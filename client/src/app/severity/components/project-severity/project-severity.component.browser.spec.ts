import { TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { ProjectSeverityComponent } from './project-severity.component';
import { SeverityApi } from '../../api/severity.api.service';
import { SeverityStore } from '../../store/severity.store';
import { Project } from '../../../project/model/project.model';
import { WindowService } from '../../../shared/window/window.service';
import { SeverityModule } from '../../severity.module';
import { page } from 'vitest/browser';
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
 * Delete flow (R-safe-state-severity-delete, task 6): click trash → fetch
 * usage → open dialog → confirm sends the migration choice → refresh store.
 */
describe('ProjectSeverityComponent delete flow (browser)', () => {
    const severity = (id: number, rank: number) => ({
        idSeverity: id,
        idProject: 10,
        title: `S${id}`,
        color: '#fff',
        protected: false,
        orderRank: rank
    });

    let severityApi: { load$: any; update$: any; delete$: any; usage$: any };
    let severityStore: { load: any };

    function setup(usage = { issues: 0, isProjectDefault: false }) {
        severityApi = {
            load$: vi.fn().mockReturnValue(of([severity(1, 1), severity(2, 2), severity(3, 3)])),
            update$: vi.fn().mockReturnValue(of(null)),
            delete$: vi.fn().mockReturnValue(of(undefined)),
            usage$: vi.fn().mockReturnValue(of(usage))
        };
        severityStore = { load: vi.fn() };

        TestBed.configureTestingModule({
            declarations: [ProjectSeverityComponent],
            imports: [ReactiveFormsModule, TranslateModule.forRoot()],
            providers: [
                { provide: SeverityApi, useValue: severityApi },
                { provide: SeverityStore, useValue: severityStore }
            ]
        });
        TestBed.overrideComponent(ProjectSeverityComponent, {
            set: { template: '', providers: [{ provide: WindowService, useValue: {} }] }
        });
        const fixture = TestBed.createComponent(ProjectSeverityComponent);
        const input: Project = {
            idProject: 10,
            name: 'P',
            color: '#000',
            idSeverityDefault: 2
        };
        fixture.componentRef.setInput('project', input);
        fixture.detectChanges();
        return { fixture, input };
    }

    it('fetches usage then opens the dialog', () => {
        const { fixture } = setup({ issues: 3, isProjectDefault: false });
        const component = fixture.componentInstance as any;

        component.onDeleteSeverity(severity(1, 1));

        expect(severityApi.usage$).toHaveBeenCalledWith(10, 1);
        expect(component.isDeleteDialogVisible()).toBe(true);
        expect(component.hasDeleteUsage()).toBe(true);
    });

    it('sends the migration choice and closes the dialog on success', () => {
        const { fixture } = setup({ issues: 3, isProjectDefault: false });
        const component = fixture.componentInstance as any;

        component.onDeleteSeverity(severity(1, 1));
        component.onConfirmDelete({ migrateTo: 2 });

        expect(severityApi.delete$).toHaveBeenCalledWith(10, 1, { migrateTo: 2 });
        expect(component.isDeleting()).toBe(false);
        expect(component.isDeleteDialogVisible()).toBe(false);
        expect(component.severities().map((s: any) => s.idSeverity)).toEqual([2, 3]);
        expect(severityStore.load).toHaveBeenCalled();
    });

    it('keeps the dialog open and stops loading on error', () => {
        const { fixture } = setup({ issues: 3, isProjectDefault: false });
        const component = fixture.componentInstance as any;
        severityApi.delete$ = vi.fn().mockReturnValue(throwError(() => new Error('boom')));

        component.onDeleteSeverity(severity(1, 1));
        component.onConfirmDelete({ migrateTo: 2 });

        expect(component.isDeleting()).toBe(false);
        expect(component.isDeleteDialogVisible()).toBe(true);
    });

    it('sends a bare delete (no intent) when there is zero usage', () => {
        const { fixture } = setup({ issues: 0, isProjectDefault: false });
        const component = fixture.componentInstance as any;

        component.onDeleteSeverity(severity(1, 1));
        component.onConfirmDelete({ migrateTo: null });

        expect(severityApi.delete$).toHaveBeenCalledWith(10, 1, undefined);
    });

    it('emits the migrated default without touching the input project', () => {
        const { fixture, input } = setup({ issues: 0, isProjectDefault: true });
        const component = fixture.componentInstance as any;
        const migrated: Project[] = [];
        component.defaultMigrated.subscribe((project: Project) => migrated.push(project));

        component.onDeleteSeverity(severity(2, 2));
        component.onConfirmDelete({ migrateTo: 3 });

        expect(migrated).toEqual([
            { idProject: 10, name: 'P', color: '#000', idSeverityDefault: 3 }
        ]);
        expect(input.idSeverityDefault).toBe(2);
        expect(component.idSeverityDefaultControl.value).toBe(3);
    });

    it('does not emit a migration when the deleted severity was not the default', () => {
        const { fixture } = setup({ issues: 0, isProjectDefault: false });
        const component = fixture.componentInstance as any;
        const migrated: Project[] = [];
        component.defaultMigrated.subscribe((project: Project) => migrated.push(project));

        component.onDeleteSeverity(severity(1, 1));
        component.onConfirmDelete({ migrateTo: 3 });

        expect(migrated).toEqual([]);
    });

    it('emits the changed default on save without touching the input project', () => {
        const { fixture, input } = setup();
        const component = fixture.componentInstance as any;
        const saved: Project[] = [];
        component.save.subscribe((project: Project) => saved.push(project));

        component.idSeverityDefaultControl.setValue(3);

        expect(saved).toEqual([{ idProject: 10, name: 'P', color: '#000', idSeverityDefault: 3 }]);
        expect(saved[0]).not.toBe(input);
        expect(input.idSeverityDefault).toBe(2);
    });
});

describe('ProjectSeverityComponent new id after a change (browser)', () => {
    const severity = (id: number, rank: number) => ({
        idSeverity: id,
        idProject: 10,
        title: `S${id}`,
        protected: false,
        orderRank: rank,
        color: '#fff'
    });

    let severityApi: { load$: any; update$: any };
    let severityStore: { load: any };
    let sWindow: { open: any };

    function setup() {
        severityApi = {
            load$: vi.fn().mockReturnValue(of([severity(1, 1), severity(2, 2), severity(3, 3)])),
            update$: vi.fn()
        };
        severityStore = { load: vi.fn() };
        sWindow = { open: vi.fn() };
        TestBed.configureTestingModule({
            declarations: [ProjectSeverityComponent],
            imports: [ReactiveFormsModule, TranslateModule.forRoot()],
            providers: [
                { provide: SeverityApi, useValue: severityApi },
                { provide: SeverityStore, useValue: severityStore }
            ]
        });
        TestBed.overrideComponent(ProjectSeverityComponent, {
            set: { template: '', providers: [{ provide: WindowService, useValue: sWindow }] }
        });
        const fixture = TestBed.createComponent(ProjectSeverityComponent);
        fixture.componentRef.setInput('project', {
            idProject: 10,
            name: 'P',
            color: '#000',
            idSeverityDefault: 2
        });
        fixture.detectChanges();
        const component = fixture.componentInstance as any;
        const migrated: Project[] = [];
        const saved: Project[] = [];
        component.defaultMigrated.subscribe((project: Project) => migrated.push(project));
        component.save.subscribe((project: Project) => saved.push(project));
        const ids = () => component.severities().map((s: any) => s.idSeverity);
        return { component, migrated, saved, ids };
    }

    it('takes over the new id of the edited project default', () => {
        const { component, migrated, saved, ids } = setup();
        sWindow.open.mockReturnValue({ onClose: of(severity(9, 2)) });

        component.onEditSeverity(component.severities()[1]);

        expect(ids()).toEqual([1, 9, 3]);
        expect(severityStore.load).toHaveBeenCalledTimes(1);
        expect(migrated).toEqual([
            { idProject: 10, name: 'P', color: '#000', idSeverityDefault: 9 }
        ]);
        expect(component.form.value.idSeverityDefault).toBe(9);
        expect(saved).toEqual([]);
    });

    it('takes over the new id of the moved project default', () => {
        const { component, migrated, saved, ids } = setup();
        severityApi.update$.mockReturnValue(of(severity(9, 3)));

        component.onReorder({ previousIndex: 1, currentIndex: 2 });

        expect(ids()).toEqual([1, 3, 9]);
        expect(severityStore.load).toHaveBeenCalledTimes(1);
        expect(migrated.map(project => project.idSeverityDefault)).toEqual([9]);
        expect(component.form.value.idSeverityDefault).toBe(9);
        expect(saved).toEqual([]);
    });

    it('leaves the project default alone when another severity gets a new id', () => {
        const { component, migrated, ids } = setup();
        sWindow.open.mockReturnValue({ onClose: of(severity(9, 1)) });

        component.onEditSeverity(component.severities()[0]);

        expect(ids()).toEqual([9, 2, 3]);
        expect(migrated).toEqual([]);
        expect(component.form.value.idSeverityDefault).toBe(2);
    });

    it('leaves the project default alone when its id stays', () => {
        const { component, migrated } = setup();
        sWindow.open.mockReturnValue({ onClose: of(severity(2, 2)) });

        component.onEditSeverity(component.severities()[1]);

        expect(migrated).toEqual([]);
    });
});

describe('ProjectSeverityComponent layout (browser)', () => {
    const LONG =
        'Waiting for the customer and for an_unbreakable_identifier_of_the_external_system';

    async function render(width: number): Promise<HTMLElement> {
        await page.viewport(width, 844);
        TestBed.configureTestingModule({
            imports: [SeverityModule, TranslateModule.forRoot()],
            providers: [
                {
                    provide: SeverityApi,
                    useValue: {
                        load$: () =>
                            of([
                                { idSeverity: 1, idProject: 10, title: 'Blocker', color: '#f00' },
                                { idSeverity: 2, idProject: 10, title: LONG, color: '#0f0' }
                            ])
                    }
                },
                { provide: SeverityStore, useValue: { load: vi.fn() } }
            ]
        });
        TestBed.inject(TranslateService).setTranslation('en', en);
        TestBed.inject(TranslateService).use('en');
        const fixture = TestBed.createComponent(ProjectSeverityComponent);
        fixture.componentRef.setInput('project', {
            idProject: 10,
            name: 'P',
            idSeverityDefault: 1
        });
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        return fixture.nativeElement;
    }

    afterEach(() => page.viewport(1280, 800));

    it.each([320, 390, 768])('shows list rows at %ipx', async width => {
        const root = await render(width);

        expect(overflowing(root)).toEqual([]);
        expect(isShown(root.querySelector('thead'))).toBe(false);
        expect(smallTargets(root, 44)).toEqual([]);
        expect(smallTargets(root, 44, '.drag-handle, .ui-select-trigger')).toEqual([]);
        expect(tableRows(root).map(textLines)).toEqual([['Blocker'], [LONG]]);
    });

    it('keeps the table on a desktop', async () => {
        const root = await render(1280);

        expect(isShown(root.querySelector('thead'))).toBe(true);
        expect(root.querySelectorAll('thead th')).toHaveLength(4);
        expect(Array.from(tableRows(root)[0].children).filter(isShown)).toHaveLength(4);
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

    it('releases the cell widths when a scroll takes the touch over', async () => {
        const root = await render(390);

        expect(widthsAfterCancel(tableRows(root)[0])).toEqual([]);
    });

    it('names the row in its buttons', async () => {
        const root = await render(1280);
        const buttons = Array.from(tableRows(root)[0].querySelectorAll('button'));

        expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual([
            'Edit Blocker',
            'Delete Blocker'
        ]);
    });

    it('shows the color once in a list row', async () => {
        const root = await render(390);
        const circles = Array.from(tableRows(root)[0].querySelectorAll('app-severity-circle'));

        expect(circles.filter(circle => isShown(circle.firstElementChild))).toHaveLength(1);
    });
});
