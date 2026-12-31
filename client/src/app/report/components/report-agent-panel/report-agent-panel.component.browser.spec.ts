import { Component, input, output, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterModule, provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import {
    AgentConversationDetail,
    AgentDialogueChoice
} from 'src/app/agent-dialogue/model/agent-conversation.model';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { DialogueFixture } from 'src/testing/dialogue.fixture';
import { TablerIconStub } from 'src/testing/stubs';
import { ReportAgentStore, ReportDraftOffer } from '../../store/report-agent.store';
import { ReportStore } from '../../store/report.store';
import { ReportDraftOfferComponent } from '../report-draft-offer/report-draft-offer.component';
import { ReportAgentPanelComponent } from './report-agent-panel.component';
import 'src/styles.scss';

@Component({ selector: 'app-agent-picker', template: '', standalone: false })
class PickerStub {
    public readonly idProject = input<number | null>(null);
    public readonly inputId = input('');
    public readonly emptyKey = input('');
    public readonly choiceChange = output<AgentDialogueChoice | null>();
}

@Component({ selector: 'app-chat-model-settings', template: '', standalone: false })
class ModelSettingsStub {
    public readonly choices = input<unknown>();
    public readonly agentName = input<string>();
    public readonly settings = input<unknown>();
    public readonly isDisabled = input(false);
    public readonly disabledHint = input<string>();
    public readonly isCompact = input(false);
    public readonly settingsChange = output<unknown>();
}

@Component({
    selector: 'app-dialogue-thread',
    template: '<ng-content select="[threadNotice]" />',
    standalone: false
})
class ThreadStub {
    public readonly emptyKey = input<string>();
    public readonly isComposerDisabled = input(false);
    public readonly isRetryDisabled = input(false);
    public readonly send = output<string>();
    public readonly retry = output<void>();
}

describe('ReportAgentPanelComponent', () => {
    const dialogue = {
        detail: signal<AgentConversationDetail | null>(null),
        isBusy: signal(false),
        updateSettings: vi.fn()
    };
    const agent = {
        dialogue,
        isOpen: signal(true),
        hasLoadFailed: signal(false),
        isWithoutDialogue: signal(false),
        isStarting: signal(false),
        offer: signal<ReportDraftOffer | null>(null),
        canSend: signal(true),
        load: vi.fn(),
        start: vi.fn(),
        startOver: vi.fn(),
        send: vi.fn(),
        retry: vi.fn(),
        undo: vi.fn(),
        useOffer: vi.fn(),
        discardOffer: vi.fn()
    };
    const report = { canUndo: signal(false), isSaving: signal(false) };
    let fixture: ComponentFixture<ReportAgentPanelComponent>;

    beforeEach(() => {
        vi.clearAllMocks();
        dialogue.detail.set(DialogueFixture.detail({ idReport: 5 }));
        agent.isOpen.set(true);
        agent.hasLoadFailed.set(false);
        agent.isWithoutDialogue.set(false);
        agent.offer.set(null);
        agent.canSend.set(true);
        report.canUndo.set(false);
        TestBed.configureTestingModule({
            imports: [TranslateModule.forRoot(), RouterModule, UiModule, TablerIconStub],
            declarations: [
                ReportAgentPanelComponent,
                ReportDraftOfferComponent,
                PickerStub,
                ModelSettingsStub,
                ThreadStub
            ],
            providers: [
                provideRouter([]),
                { provide: ReportAgentStore, useValue: agent },
                { provide: ReportStore, useValue: report }
            ]
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
    });

    afterEach(async () => {
        fixture.destroy();
        await page.viewport(1280, 800);
    });

    function render(): void {
        fixture = TestBed.createComponent(ReportAgentPanelComponent);
        fixture.componentRef.setInput('idProject', 3);
        fixture.detectChanges();
    }

    const find = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const click = (id: string) => {
        find(id)!.querySelector('button')!.click();
        fixture.detectChanges();
    };
    const child = <T>(selector: string) =>
        fixture.debugElement.query(node => node.name === selector).componentInstance as T;

    it('asks who should build the report first', () => {
        dialogue.detail.set(null);
        agent.isWithoutDialogue.set(true);
        render();
        const picker = child<PickerStub>('app-agent-picker');
        const choice = { idUserAgent: 9, model: null, effort: null };

        expect(picker.idProject()).toBe(3);
        expect(find('report-agent-start')!.querySelector('button')!.disabled).toBe(true);

        picker.choiceChange.emit(choice);
        fixture.detectChanges();
        click('report-agent-start');

        expect(agent.start).toHaveBeenCalledExactlyOnceWith(choice);
    });

    it('offers another try when the dialogue did not load', () => {
        dialogue.detail.set(null);
        agent.hasLoadFailed.set(true);
        render();

        click('report-agent-reload');

        expect(agent.load).toHaveBeenCalled();
    });

    it('hands messages and Retry over and stops them while they cannot be sent', () => {
        render();
        const thread = child<ThreadStub>('app-dialogue-thread');

        thread.send.emit('Add a chart');
        thread.retry.emit();
        expect(agent.send).toHaveBeenCalledWith('Add a chart');
        expect(agent.retry).toHaveBeenCalled();

        agent.canSend.set(false);
        fixture.detectChanges();
        expect(thread.isComposerDisabled()).toBe(true);
        expect(thread.isRetryDisabled()).toBe(true);
    });

    it('takes the draft back', () => {
        report.canUndo.set(true);
        render();

        expect(find('report-agent-show')).toBeNull();
        click('report-agent-undo');

        expect(agent.undo).toHaveBeenCalled();
    });

    it('explains that the unfinished draft has to be decided first', () => {
        agent.offer.set({ isReportChanged: true });
        render();

        expect(find('report-draft-offer')!.textContent).toContain(en.REPORT.AI.OFFER_CHANGED);
        expect(find('report-agent-panel')!.textContent).toContain(en.REPORT.AI.OFFER_FIRST);

        click('report-draft-use');
        click('report-draft-discard');
        expect(agent.useOffer).toHaveBeenCalled();
        expect(agent.discardOffer).toHaveBeenCalled();
    });

    it('asks before it starts over', async () => {
        render();

        click('report-agent-restart');
        expect(agent.startOver).not.toHaveBeenCalled();
        expect(document.body.textContent).toContain(en.REPORT.AI.START_OVER_CONFIRM);
        await page.getByRole('button', { name: en.REPORT.AI.START_OVER }).last().click();

        expect(agent.startOver).toHaveBeenCalled();
    });

    it.each([
        [820, 312],
        [1440, 476]
    ])('leaves room for the report in a window %i px wide', async (viewport, width) => {
        await page.viewport(viewport, 1000);
        render();

        const drawer = document.querySelector('.ui-drawer')!;
        expect(Math.round(drawer.getBoundingClientRect().width)).toBe(width);
        expect(drawer.scrollWidth).toBeLessThanOrEqual(drawer.clientWidth);
    });

    it('covers the report on a phone and gives way to it', async () => {
        await page.viewport(390, 800);
        report.canUndo.set(true);
        render();
        expect(document.querySelector('.ui-drawer')!.getBoundingClientRect().width).toBe(390);

        click('report-agent-show');

        expect(agent.isOpen()).toBe(false);
        expect(find('report-agent-panel')).toBeNull();
    });
});
