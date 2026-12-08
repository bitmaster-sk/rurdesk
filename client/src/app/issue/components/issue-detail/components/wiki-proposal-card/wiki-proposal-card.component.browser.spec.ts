import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';
import { By } from '@angular/platform-browser';
import { DatePipe } from '@angular/common';
import { AvatarStub, TablerIconStub, UiButtonStub, UiTagStub } from 'src/testing/stubs';
import { WikiProposalKind } from 'src/app/wiki/constants/wiki-proposal-kind.enum';
import { WikiProposalState } from 'src/app/wiki/constants/wiki-proposal-state.enum';
import { WikiSpaceKind } from 'src/app/wiki/constants/wiki-space-kind.enum';
import { WikiProposal } from 'src/app/wiki/model/wiki-proposal.model';
import { page as browser } from 'vitest/browser';
import { WikiProposalCardComponent } from './wiki-proposal-card.component';
import 'src/tailwind.css';

function proposal(overrides: Partial<WikiProposal> = {}): WikiProposal {
    return {
        idProposal: 5,
        idRun: 19,
        idUserAgent: 3,
        createBy: 3,
        authorName: 'Kimi',
        idIssue: 175,
        idIssuePublic: 175,
        issueTitle: 'Reuse the branch',
        idProject: 7,
        idSpace: 2,
        spaceKind: WikiSpaceKind.Project,
        kind: WikiProposalKind.Update,
        idPage: 40,
        slug: 'agent-run',
        title: 'Agent run',
        summary: '',
        body: 'new',
        idParent: null,
        parentSlug: null,
        parentTitle: null,
        reason: 'The branch name is not deterministic any more.',
        baseVersion: 4,
        agentAccess: null,
        state: WikiProposalState.Open,
        decidedBy: null,
        decidedAt: null,
        decisionNote: null,
        resultVersion: null,
        pageVersion: 4,
        pageTitle: 'Agent run',
        pageParentTitle: null,
        isPageLive: true,
        createAt: '2026-10-08T10:00:00Z',
        updateAt: '2026-10-08T11:00:00Z',
        ...overrides
    };
}

function isShown(node: Element | null): boolean {
    return !!node && getComputedStyle(node).display !== 'none';
}

describe('WikiProposalCardComponent', () => {
    let fixture: ComponentFixture<WikiProposalCardComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [WikiProposalCardComponent],
            imports: [
                TranslateModule.forRoot(),
                RouterModule,
                DatePipe,
                AvatarStub,
                TablerIconStub,
                UiButtonStub,
                UiTagStub
            ],
            providers: [provideRouter([])]
        }).compileComponents();
        fixture = TestBed.createComponent(WikiProposalCardComponent);
    });

    function render(value: WikiProposal): HTMLElement {
        fixture.componentRef.setInput('proposal', value);
        fixture.componentRef.setInput('author', {
            idUser: 3,
            name: 'Kimi',
            email: '',
            colorAvatarBg: ''
        });
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it('shows what the agent proposes, why, and links to the page', () => {
        const el = render(proposal());

        expect(fixture.debugElement.query(By.directive(AvatarStub)).componentInstance.name()).toBe(
            'Kimi'
        );
        expect(el.querySelector('.author')?.textContent).toContain('Kimi');
        expect(el.querySelector('.kind-badge')?.textContent).toContain('WIKI.PROPOSAL.CARD');
        expect(el.textContent).toContain('WIKI.PROPOSAL.KIND.UPDATE');
        expect(el.textContent).toContain('The branch name is not deterministic any more.');
        expect(el.querySelector('a.page')?.getAttribute('href')).toBe(
            '/project/7/wiki/project/agent-run'
        );
        expect(el.querySelector('[data-testid="wiki-proposal-card-state"]')?.textContent).toContain(
            'WIKI.PROPOSAL.STATE.OPEN'
        );
    });

    it('names a page that does not exist yet without linking it', () => {
        const el = render(
            proposal({
                kind: WikiProposalKind.Create,
                idPage: null,
                isPageLive: false,
                title: 'Retention',
                state: WikiProposalState.Ready
            })
        );

        expect(el.querySelector('a.page')).toBeNull();
        expect(el.querySelector('span.page')?.textContent).toContain('Retention');
        expect(el.querySelector('[data-testid="wiki-proposal-card-state"]')?.textContent).toContain(
            'WIKI.PROPOSAL.STATE.READY'
        );
    });

    it('names the author stored with the proposal when they are not a project member', () => {
        fixture.componentRef.setInput('proposal', proposal({ idRun: null, authorName: 'Tomas' }));
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;

        expect(el.querySelector('.author')?.textContent).toContain('Tomas');
        expect(fixture.debugElement.query(By.directive(AvatarStub)).componentInstance.name()).toBe(
            'Tomas'
        );
    });

    describe('on a phone', () => {
        // The card exists before the test starts; it is turned once it has its proposal.
        afterEach(async () => browser.viewport(1280, 800));

        it('hides the marker and gives the card the whole row', async () => {
            const el = render(proposal());
            await browser.viewport(390, 844);
            const item = el.querySelector('.activity-item') as HTMLElement;
            const card = el.querySelector('.proposal-card') as HTMLElement;

            expect(isShown(el.querySelector('.activity-marker'))).toBe(false);
            expect(card.getBoundingClientRect().width).toBe(item.getBoundingClientRect().width);
        });

        it('shows the avatar in the header, right before the name', async () => {
            const el = render(proposal());
            await browser.viewport(390, 844);
            const avatar = el.querySelector('.proposal-header app-avatar') as HTMLElement;
            const name = el.querySelector('.proposal-header .author') as HTMLElement;

            expect(isShown(avatar)).toBe(true);
            const gap = name.getBoundingClientRect().left - avatar.getBoundingClientRect().right;
            expect(gap).toBeGreaterThanOrEqual(0);
            expect(gap).toBeLessThan(12);
        });
    });

    it('keeps the marker and no avatar in the header above a phone', () => {
        const el = render(proposal());

        expect(isShown(el.querySelector('.activity-marker'))).toBe(true);
        expect(isShown(el.querySelector('.proposal-header app-avatar'))).toBe(false);
    });
});
