import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
    IconCopy,
    IconDeviceFloppy,
    IconDotsVertical,
    IconPencil,
    IconPrinter,
    IconShare,
    IconSparkles,
    IconTrash,
    IconX,
    TablerIconComponent,
    provideTablerIcons
} from '@tabler/icons-angular';
import { Subject, of } from 'rxjs';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { AclStore } from 'src/app/project/store/acl.store';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { ReportFixture } from 'src/testing/report.fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportApi } from '../../api/report.api.service';
import { Report, UpdateReportReq } from '../../model/report.model';
import { ReportActionsComponent } from './report-actions.component';
import 'src/styles.scss';

const AUTHOR = 1;
const OTHER = 2;

describe('ReportActionsComponent', () => {
    const user = signal({ idUser: AUTHOR });
    const canUpdateProject = signal(false);
    const canCreateReport = signal(true);
    const api = { update$: vi.fn(), delete$: vi.fn() };

    beforeEach(async () => {
        user.set({ idUser: AUTHOR });
        canUpdateProject.set(false);
        canCreateReport.set(true);
        vi.resetAllMocks();
        api.update$.mockImplementation((_: number, change: UpdateReportReq) =>
            of(ReportFixture.report(change))
        );
        api.delete$.mockReturnValue(of(undefined));
        await TestBed.configureTestingModule({
            imports: [
                TranslateModule.forRoot(),
                ReactiveFormsModule,
                UiModule,
                TablerIconComponent
            ],
            declarations: [ReportActionsComponent],
            providers: [
                provideTablerIcons({
                    IconCopy,
                    IconDeviceFloppy,
                    IconDotsVertical,
                    IconPencil,
                    IconPrinter,
                    IconShare,
                    IconSparkles,
                    IconTrash,
                    IconX
                }),
                { provide: AuthStore, useValue: { user } },
                { provide: AclStore, useValue: { canUpdateProject, canCreateReport } },
                { provide: ReportApi, useValue: api }
            ]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    afterEach(() => {
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
    });

    function render(report: Partial<Report> = {}, hasChosen = true) {
        const fixture = TestBed.createComponent(ReportActionsComponent);
        const events: unknown[] = [];
        fixture.componentRef.setInput('report', ReportFixture.report(report));
        fixture.componentRef.setInput('hasChosen', hasChosen);
        fixture.componentInstance.changed.subscribe(changed => events.push(changed));
        fixture.componentInstance.left.subscribe(() => events.push('left'));
        fixture.componentInstance.filtersSaved.subscribe(() => events.push('filters'));
        fixture.componentInstance.editRequested.subscribe(() => events.push('edit'));
        fixture.componentInstance.aiRequested.subscribe(() => events.push('ai'));
        fixture.componentInstance.copyRequested.subscribe(() => events.push('copy'));
        fixture.detectChanges();
        const find = (id: string) =>
            document.querySelector<HTMLElement>(`[data-testid="${id}"]`) ?? null;
        const click = (id: string) => {
            const node = find(id)!;
            (node.querySelector('button') ?? node).click();
            fixture.detectChanges();
        };
        const menu = () => {
            click('report-menu');
            return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
        };
        const pick = (label: string) => {
            menu()
                .find(item => item.textContent.includes(label))!
                .click();
            fixture.detectChanges();
        };
        return { fixture, events, find, click, menu, pick };
    }

    it('prints for everyone and manages for the author', () => {
        const print = vi.spyOn(window, 'print').mockImplementation(() => {});
        const { click, menu, events } = render();
        click('report-print');
        click('report-save-filters');

        expect(print).toHaveBeenCalledTimes(1);
        expect(events).toEqual(['filters']);
        expect(menu().map(item => item.textContent.trim())).toEqual([
            'Edit with AI',
            'Rename',
            'Share with the project',
            'Save as a copy',
            'Delete'
        ]);
        print.mockRestore();
    });

    it('hands the report over to the agent', () => {
        const { pick, events } = render();
        pick('Edit with AI');
        expect(events).toEqual(['ai']);
    });

    it('offers to save filters only when they differ', () => {
        expect(render({}, false).find('report-save-filters')).toBeNull();
    });

    it('lets a member only print and copy the report of somebody else', () => {
        user.set({ idUser: OTHER });
        const { find, menu, pick, events, click } = render({ isShared: true });
        expect(find('report-print')).not.toBeNull();
        expect(find('report-edit')).toBeNull();
        expect(find('report-save-filters')).toBeNull();
        expect(menu().map(item => item.textContent.trim())).toEqual(['Save as a copy']);

        click('report-menu');
        pick('Save as a copy');
        expect(events).toEqual(['copy']);
    });

    it('has no menu for a viewer of the project', () => {
        user.set({ idUser: OTHER });
        canCreateReport.set(false);
        expect(render({ isShared: true }).find('report-menu')).toBeNull();
    });

    it('starts the edit, but not during another change of the report', () => {
        const { fixture, click, find, events, pick } = render();
        const edit = () => find('report-edit')!.querySelector('button')!;
        click('report-edit');
        expect(events).toEqual(['edit']);

        fixture.componentRef.setInput('isSavingFilters', true);
        fixture.detectChanges();
        expect(edit().disabled).toBe(true);
        fixture.componentRef.setInput('isSavingFilters', false);
        fixture.detectChanges();

        api.update$.mockReturnValue(new Subject());
        pick('Share with the project');
        expect(edit().disabled).toBe(true);
    });

    it('changes nothing else while the edit is starting', () => {
        const { fixture, find } = render();
        fixture.componentRef.setInput('isStartingEdit', true);
        fixture.detectChanges();
        for (const id of ['report-save-filters', 'report-menu']) {
            expect(find(id)!.querySelector('button')!.disabled).toBe(true);
        }
    });

    it('lets an owner manage a shared report', () => {
        user.set({ idUser: OTHER });
        canUpdateProject.set(true);
        expect(render({ isShared: true }).find('report-menu')).not.toBeNull();
    });

    it('renames without touching the rest', () => {
        const { fixture, pick, click, events, find } = render();
        pick('Rename');
        const type = (id: string, value: string) => {
            const field = find(id) as HTMLInputElement;
            field.value = value;
            field.dispatchEvent(new Event('input'));
            fixture.detectChanges();
        };
        type('report-name-input', '   ');
        click('report-rename-save');
        expect(api.update$).not.toHaveBeenCalled();

        type('report-name-input', ' Monthly ');
        type('report-description-input', 'Boss');
        click('report-rename-save');
        expect(api.update$).toHaveBeenCalledWith(5, { name: 'Monthly', description: 'Boss' });
        expect(events).toEqual([expect.objectContaining({ name: 'Monthly' })]);
    });

    it('shares and unshares an own report at once', () => {
        const { pick, events } = render();
        pick('Share with the project');
        expect(api.update$).toHaveBeenCalledWith(5, { isShared: true });
        expect(events).toEqual([expect.objectContaining({ isShared: true })]);
    });

    it('warns an owner who unshares the report of somebody else, then leaves it', () => {
        user.set({ idUser: OTHER });
        canUpdateProject.set(true);
        const { pick, click, events, find } = render({ isShared: true });
        pick('Stop sharing');
        expect(api.update$).not.toHaveBeenCalled();
        expect(find('report-confirm-text')!.textContent).toContain('you lose access');

        click('report-confirm');
        expect(api.update$).toHaveBeenCalledWith(5, { isShared: false });
        expect(events).toEqual(['left']);
    });

    it('deletes after a confirmation', () => {
        const { pick, click, events, find } = render();
        pick('Delete');
        expect(api.delete$).not.toHaveBeenCalled();
        expect(find('report-confirm-text')!.textContent).toContain('Weekly');

        click('report-confirm');
        expect(api.delete$).toHaveBeenCalledWith(5);
        expect(events).toEqual(['left']);
    });
});
