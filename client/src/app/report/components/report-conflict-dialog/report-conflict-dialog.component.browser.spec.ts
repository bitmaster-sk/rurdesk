import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { IconX, TablerIconComponent, provideTablerIcons } from '@tabler/icons-angular';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReportConflictDialogComponent } from './report-conflict-dialog.component';

describe('ReportConflictDialogComponent', () => {
    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), UiModule, TablerIconComponent],
            declarations: [ReportConflictDialogComponent],
            providers: [provideTablerIcons({ IconX })]
        }).compileComponents();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        document.querySelectorAll('.cdk-overlay-container').forEach(node => node.remove());
    });

    function render(isGone: boolean, canCopy = true) {
        const fixture = TestBed.createComponent(ReportConflictDialogComponent);
        const events: string[] = [];
        fixture.componentInstance.overwritten.subscribe(() => events.push('overwrite'));
        fixture.componentInstance.copied.subscribe(() => events.push('copy'));
        fixture.componentInstance.closed.subscribe(() => events.push('close'));
        fixture.componentRef.setInput('isGone', isGone);
        fixture.componentRef.setInput('canCopy', canCopy);
        fixture.detectChanges();
        const button = (id: string) =>
            document.querySelector<HTMLButtonElement>(`[data-testid="${id}"] button`);
        return { events, button };
    }

    it('offers to overwrite, to copy and to go on', () => {
        const { events, button } = render(false);
        button('report-conflict-overwrite')!.click();
        button('report-conflict-copy')!.click();
        button('report-conflict-keep')!.click();
        expect(events).toEqual(['overwrite', 'copy', 'close']);
    });

    it('cannot overwrite a report that is gone', () => {
        const { button } = render(true);
        expect(button('report-conflict-overwrite')).toBeNull();
        expect(button('report-conflict-copy')).not.toBeNull();
        expect(document.body.textContent).toContain(en.REPORT.CONFLICT.GONE);
    });

    it('offers no copy to who cannot create reports', () => {
        expect(render(false, false).button('report-conflict-copy')).toBeNull();
    });
});
