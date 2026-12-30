import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { IconX, TablerIconComponent, provideTablerIcons } from '@tabler/icons-angular';
import { of, throwError } from 'rxjs';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { ReportFixture } from 'src/testing/report.fixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReportApi } from '../../api/report.api.service';
import { Report } from '../../model/report.model';
import { ReportCopyDialogComponent } from './report-copy-dialog.component';

describe('ReportCopyDialogComponent', () => {
    const api = { insert$: vi.fn() };
    const copy = ReportFixture.report({ idReport: 9 });

    beforeEach(async () => {
        vi.resetAllMocks();
        api.insert$.mockReturnValue(of(copy));
        await TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), FormsModule, UiModule, TablerIconComponent],
            declarations: [ReportCopyDialogComponent],
            providers: [provideTablerIcons({ IconX }), { provide: ReportApi, useValue: api }]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
    });

    async function render(over: Partial<Report> = {}) {
        const fixture = TestBed.createComponent(ReportCopyDialogComponent);
        const copied: Report[] = [];
        fixture.componentInstance.copied.subscribe(report => copied.push(report));
        const report = ReportFixture.report(over);
        const definition = { ...report.definition, blocks: [] };
        fixture.componentRef.setInput('report', report);
        fixture.componentRef.setInput('definition', definition);
        const settle = async () => {
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
        };
        await settle();
        const name = document.querySelector<HTMLInputElement>('[data-testid="report-copy-name"]')!;
        const save = async () => {
            document
                .querySelector<HTMLButtonElement>('[data-testid="report-copy-save"] button')!
                .click();
            await settle();
        };
        return { definition, copied, name, save, settle };
    }

    it('saves a private copy with the given content', async () => {
        const { definition, copied, name, save } = await render({ isShared: true });
        expect(name.value).toBe('Copy of Weekly');
        await save();
        expect(api.insert$).toHaveBeenCalledWith({
            idProject: 3,
            name: 'Copy of Weekly',
            description: 'For the team',
            isShared: false,
            definition
        });
        expect(copied).toEqual([copy]);
    });

    it('fits the name into 100 characters', async () => {
        const { name } = await render({ name: 'x'.repeat(100) });
        expect(name.value).toBe(`Copy of ${'x'.repeat(92)}`);
    });

    it('needs a name', async () => {
        const { name, save, settle } = await render();
        name.value = '  ';
        name.dispatchEvent(new Event('input'));
        await settle();
        await save();
        expect(api.insert$).not.toHaveBeenCalled();
    });

    it('stays open after a failure', async () => {
        api.insert$.mockReturnValueOnce(throwError(() => new Error('limit')));
        const { copied, save } = await render();
        await save();
        expect(copied).toEqual([]);
        await save();
        expect(copied).toEqual([copy]);
    });
});
