import { Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { RouterModule, provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { AgentPhase } from 'src/app/agent/model/agent-phase.enum';
import { IssueInfoSection } from 'src/app/issue/constants/issue-info-section.enum';
import { IssueDetailsRequest } from 'src/app/issue/entity/issue-details-request.entity';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { Fixtures } from 'src/testing/fixtures';
import { sheetPane } from 'src/testing/sheet';
import { TablerIconStub } from 'src/testing/stubs';
import { IssuePhoneBarComponent } from './issue-phone-bar.component';
import 'src/styles.scss';

@Component({ selector: 'app-tracker-control', template: '' })
class TrackerControlStub {
    public readonly variant = input<unknown>(null);
}

const ACTIONS: UiMenuItem[] = [
    { label: 'Clone', command: () => undefined },
    { label: 'Delete', command: () => undefined }
];

describe('IssuePhoneBarComponent (browser)', () => {
    let fixture: ComponentFixture<IssuePhoneBarComponent>;

    beforeEach(async () => {
        await page.viewport(390, 844);
        await TestBed.configureTestingModule({
            declarations: [IssuePhoneBarComponent],
            imports: [
                RouterModule,
                TranslateModule.forRoot(),
                UiModule,
                TablerIconStub,
                TrackerControlStub
            ],
            providers: [provideNoopAnimations(), provideRouter([])]
        }).compileComponents();
    });

    function render(inputs: Record<string, unknown> = {}): HTMLElement {
        fixture = TestBed.createComponent(IssuePhoneBarComponent);
        const all: Record<string, unknown> = {
            backLink: ['/project', 7, 'issue', 'view', 'kanban'],
            actions: ACTIONS,
            ...inputs
        };
        for (const [name, value] of Object.entries(all)) {
            fixture.componentRef.setInput(name, value);
        }
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    function byTestId(host: HTMLElement, id: string): HTMLElement | null {
        return host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    }

    it('names where the way back leads, without the number the header under it shows', () => {
        const title = byTestId(render(), 'issue-bar-title')?.textContent?.trim();

        expect(title).toBe('HOME.TASKS');
    });

    it('shows no state of a run when the agent never ran', () => {
        expect(byTestId(render(), 'issue-bar-run')).toBeNull();
    });

    it('shows the phase of the agent run', () => {
        const waiting = byTestId(
            render({ run: Fixtures.agentRun({ phase: AgentPhase.AwaitingApproval }) }),
            'issue-bar-run'
        ) as HTMLElement;
        expect(waiting.textContent).toContain('AGENT.PHASE.AWAITING_APPROVAL');
        expect(waiting.querySelector('ui-tag')?.classList).toContain('ui-tag--warn');
        expect(waiting.classList).not.toContain('bar__run--live');

        const parked = byTestId(
            render({ run: Fixtures.agentRun({ phase: AgentPhase.InProgress, isParked: true }) }),
            'issue-bar-run'
        ) as HTMLElement;
        expect(parked.textContent).toContain('AGENT.PHASE.PAUSED');
        expect(parked.classList).not.toContain('bar__run--live');

        const working = byTestId(
            render({ run: Fixtures.agentRun({ phase: AgentPhase.InProgress }) }),
            'issue-bar-run'
        ) as HTMLElement;
        expect(working.classList).toContain('bar__run--live');
        expect(working.querySelector('ui-tag')?.classList).toContain('ui-tag--info');
    });

    it('asks for the development of the task from the state of the run', () => {
        const host = render({ run: Fixtures.agentRun() });
        const requests: IssueDetailsRequest[] = [];
        fixture.componentInstance.detailsRequested.subscribe(request => requests.push(request));
        const button = byTestId(host, 'issue-bar-run') as HTMLElement;

        button.click();

        expect(requests).toEqual([{ section: IssueInfoSection.Development, origin: button }]);
        expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    });

    it('reads the state of the run in words, not in translation keys', () => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        const run = byTestId(
            render({ run: Fixtures.agentRun({ phase: AgentPhase.AwaitingInput }) }),
            'issue-bar-run'
        ) as HTMLElement;

        expect(run.textContent?.trim()).toBe('Awaiting input');
        expect(run.getAttribute('aria-label')).toBe('Agent run: Awaiting input. Open the run');
    });

    it('fits a long state of the run into 320 px without pushing a button out', async () => {
        await page.viewport(320, 700);
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        const host = render({ run: Fixtures.agentRun({ phase: AgentPhase.AwaitingApproval }) });
        const run = byTestId(host, 'issue-bar-run') as HTMLElement;

        expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
        expect(run.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
        for (const id of ['issue-bar-back', 'issue-bar-actions']) {
            expect((byTestId(host, id) as HTMLElement).getBoundingClientRect().width, id).toBe(44);
        }
    });

    it('links back to the given target with its query', () => {
        const back = byTestId(render({ backQueryParams: { view: 3 } }), 'issue-bar-back');

        expect(back?.getAttribute('href')).toBe('/project/7/issue/view/kanban?view=3');
        expect(back?.getAttribute('aria-label')).toBe('ISSUE.DETAIL.BACK');
    });

    it('links back without a query when there is none', () => {
        expect(byTestId(render(), 'issue-bar-back')?.getAttribute('href')).toBe(
            '/project/7/issue/view/kanban'
        );
    });

    it('keeps the running timer in the bar', () => {
        expect(render().querySelector('app-tracker-control')).not.toBeNull();
    });

    it('opens the actions as a sheet', async () => {
        const actions = byTestId(render(), 'issue-bar-actions') as HTMLElement;
        expect(actions.getAttribute('aria-haspopup')).toBe('menu');

        actions.click();
        fixture.detectChanges();
        await fixture.whenStable();

        const rows = Array.from(sheetPane()?.querySelectorAll('[role="menuitem"]') ?? []);
        expect(rows.map(row => row.textContent?.trim())).toEqual(['Clone', 'Delete']);
    });

    it('has no actions button without actions', () => {
        expect(byTestId(render({ actions: [] }), 'issue-bar-actions')).toBeNull();
    });

    it('has targets a finger can hit', () => {
        const host = render();

        for (const id of ['issue-bar-back', 'issue-bar-actions']) {
            const rect = (byTestId(host, id) as HTMLElement).getBoundingClientRect();
            expect(rect.width, id).toBeGreaterThanOrEqual(44);
            expect(rect.height, id).toBeGreaterThanOrEqual(44);
        }
        expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
    });
});
