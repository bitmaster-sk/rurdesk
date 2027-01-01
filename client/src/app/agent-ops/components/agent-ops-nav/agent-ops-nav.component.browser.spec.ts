import { TestBed } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import en from 'src/assets/i18n/en.json';
import { smallTargets } from 'src/testing/touch';
import { page } from 'vitest/browser';
import { AgentOpsModule } from '../../agent-ops.module';
import { AgentOpsNavComponent } from './agent-ops-nav.component';
import 'src/styles.scss';

describe('AgentOpsNavComponent (browser)', () => {
    async function open(url: string): Promise<HTMLElement> {
        TestBed.configureTestingModule({
            imports: [
                AgentOpsModule,
                RouterModule.forRoot([{ path: '**', component: AgentOpsNavComponent }]),
                TranslateModule.forRoot()
            ]
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        const harness = await RouterTestingHarness.create(url);
        await harness.fixture.whenStable();
        harness.detectChanges();
        return harness.fixture.nativeElement;
    }

    it.each([
        ['/agents', 'Agents'],
        ['/agents?x=1', 'Agents'],
        ['/agents/runs', 'Runs'],
        ['/agents/runs?view=finished&agent=5', 'Runs']
    ])('marks the page %s as %s', async (url, name) => {
        const root = await open(url);
        const links = Array.from(root.querySelectorAll('nav a'));
        expect(links.map(link => link.textContent?.trim())).toEqual(['Agents', 'Runs']);
        expect(links.map(link => link.getAttribute('href'))).toEqual(['/agents', '/agents/runs']);
        expect(
            links
                .filter(link => link.getAttribute('aria-current') === 'page')
                .map(link => link.textContent?.trim())
        ).toEqual([name]);
    });

    it('is easy to tap on a phone', async () => {
        await page.viewport(390, 800);
        try {
            expect(smallTargets(await open('/agents'), 44, 'a')).toEqual([]);
        } finally {
            await page.viewport(1280, 800);
        }
    });
});
