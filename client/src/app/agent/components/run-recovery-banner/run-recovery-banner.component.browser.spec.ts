import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import en from 'src/assets/i18n/en.json';
import { TablerIconStub } from 'src/testing/stubs';
import { beforeEach, describe, expect, it } from 'vitest';
import { UiModule } from '../../../ui/ui.module';
import { RunRecoveryBannerComponent } from './run-recovery-banner.component';

const DETAIL = 'mise install (agent-environment.toml): exit status 1';

describe('RunRecoveryBannerComponent', () => {
    let fixture: ComponentFixture<RunRecoveryBannerComponent>;

    beforeEach(() => {
        TestBed.configureTestingModule({
            declarations: [RunRecoveryBannerComponent],
            imports: [UiModule, TablerIconStub, TranslateModule.forRoot()]
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        fixture = TestBed.createComponent(RunRecoveryBannerComponent);
        fixture.componentRef.setInput('idRun', 1);
    });

    function errorLines(errorKey: string | null, errorDetail: string | null): string[] {
        fixture.componentRef.setInput('errorKey', errorKey);
        fixture.componentRef.setInput('errorDetail', errorDetail);
        fixture.detectChanges();
        const lines = (fixture.nativeElement as HTMLElement).querySelectorAll(
            '.recovery-banner__error'
        );
        return Array.from(lines, line => line.textContent?.trim() ?? '');
    }

    it('shows the explanation and the detail of an error', () => {
        expect(errorLines('AGENT.ERROR.ENVIRONMENT_FAILED', DETAIL)).toEqual([
            en.AGENT.ERROR.ENVIRONMENT_FAILED,
            DETAIL
        ]);
    });

    it('shows the explanation alone when there is no detail', () => {
        expect(errorLines('AGENT.ERROR.CRASH_RECOVERY', null)).toEqual([
            en.AGENT.ERROR.CRASH_RECOVERY
        ]);
    });

    it('shows only the detail when the reason has no explanation', () => {
        expect(errorLines('AGENT.ERROR.TESTS_KEEP_FAILING', DETAIL)).toEqual([DETAIL]);
    });

    it('shows no error line without an error', () => {
        expect(errorLines(null, null)).toEqual([]);
    });
});
