import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { IssueInfoSection } from 'src/app/issue/constants/issue-info-section.enum';
import { IssueDetailsRequest } from 'src/app/issue/entity/issue-details-request.entity';
import en from 'src/assets/i18n/en.json';
import { Fixtures } from 'src/testing/fixtures';
import {
    AvatarStub,
    IssueBreadcrumbStub,
    IssueTagsStub,
    IssueTypeBadgeStub,
    SeverityCircleStub,
    StateBadgeStub,
    TablerIconStub
} from 'src/testing/stubs';
import { IssuePhoneHeaderComponent } from './issue-phone-header.component';
import 'src/tailwind.css';
import 'src/styles.scss';

const ISSUE = Fixtures.issue({
    idIssue: 10,
    idIssuePublic: 42,
    idState: 1,
    idSeverity: 1,
    idIssueType: 1,
    assignedTo: 1,
    title: 'Fix the login form'
});
const USERS = new Map([[1, Fixtures.user({ idUser: 1, name: 'Ada' })]]);

describe('IssuePhoneHeaderComponent (browser)', () => {
    let fixture: ComponentFixture<IssuePhoneHeaderComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [IssuePhoneHeaderComponent],
            imports: [
                TranslateModule.forRoot(),
                AvatarStub,
                IssueBreadcrumbStub,
                IssueTagsStub,
                IssueTypeBadgeStub,
                SeverityCircleStub,
                StateBadgeStub,
                TablerIconStub
            ]
        }).compileComponents();
        await page.viewport(390, 844);
    });

    function render(inputs: Record<string, unknown> = {}): HTMLElement {
        fixture = TestBed.createComponent(IssuePhoneHeaderComponent);
        const all: Record<string, unknown> = {
            issue: ISSUE,
            states: [Fixtures.state()],
            severities: [Fixtures.severity()],
            issueTypes: [Fixtures.issueType()],
            usersMap: USERS,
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

    it('shows the direct parent above the title', () => {
        const host = render();
        const crumb = fixture.debugElement.query(By.directive(IssueBreadcrumbStub));
        const { idProject, isParentOnly } = crumb.componentInstance as IssueBreadcrumbStub;

        expect(idProject()).toBe(ISSUE.idProject);
        expect(isParentOnly()).toBe(true);
        expect(
            (crumb.nativeElement as HTMLElement).compareDocumentPosition(host.querySelector('h1')!)
        ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it('shows type, state, severity in the order of the phone list', () => {
        const meta = byTestId(render(), 'issue-head-meta') as HTMLElement;
        const order = Array.from(
            meta.querySelectorAll('app-issue-type-badge, app-state-badge, app-severity-circle')
        ).map(node => node.tagName.toLowerCase());

        expect(order).toEqual(['app-issue-type-badge', 'app-state-badge', 'app-severity-circle']);
        expect(meta.textContent).toContain('Bug');
        expect(meta.textContent).toContain('New');
        expect(meta.textContent).toContain('High');
    });

    it('leaves the type out of a task without one and names a missing severity', () => {
        const meta = byTestId(
            render({ issue: { ...ISSUE, idIssueType: null, idSeverity: null } }),
            'issue-head-meta'
        ) as HTMLElement;

        expect(meta.querySelector('app-issue-type-badge')).toBeNull();
        expect(meta.textContent).toContain('NONE');
    });

    it('shows the title', () => {
        expect(render().querySelector('h1')?.textContent?.trim()).toBe('Fix the login form');
    });

    it('shows the assignee, or Unassigned', () => {
        expect(byTestId(render(), 'issue-head-assignee')?.textContent).toContain('Ada');
        expect(render().querySelector('app-avatar')).not.toBeNull();

        const nobody = render({ issue: { ...ISSUE, assignedTo: null } });
        expect(byTestId(nobody, 'issue-head-assignee')?.textContent).toContain('KANBAN.UNASSIGNED');
        expect(nobody.querySelector('app-avatar')).toBeNull();
    });

    it('shows the number of the task before its type, as a row of the list does', () => {
        const host = render();
        const id = byTestId(host, 'issue-head-id') as HTMLElement;
        const meta = byTestId(host, 'issue-head-meta') as HTMLElement;

        expect(id.textContent?.trim()).toBe('#42');
        expect(id.getBoundingClientRect().right).toBeLessThanOrEqual(
            meta.getBoundingClientRect().left
        );
        expect(id.getBoundingClientRect().top).toBeLessThan(meta.getBoundingClientRect().bottom);
        expect(id.getBoundingClientRect().bottom).toBeGreaterThan(meta.getBoundingClientRect().top);
    });

    it('shows two tags of the task at the right of the assignee', () => {
        const host = render({ issue: { ...ISSUE, idsTag: [5, 6, 7] } });
        const tags = fixture.debugElement.query(By.directive(IssueTagsStub));
        const stub = tags.componentInstance as IssueTagsStub;
        const who = byTestId(host, 'issue-head-assignee') as HTMLElement;
        const box = (tags.nativeElement as HTMLElement).parentElement as HTMLElement;
        const content = parseFloat(getComputedStyle(host).paddingRight);

        expect(stub.idsTag()).toEqual([5, 6, 7]);
        expect(stub.max()).toBe(2);
        expect(box.getBoundingClientRect().left).toBeGreaterThanOrEqual(
            who.getBoundingClientRect().right
        );
        expect(Math.round(box.getBoundingClientRect().right)).toBe(
            Math.round(host.getBoundingClientRect().right - content)
        );
    });

    it('has no place for tags on a task without them', () => {
        render();

        expect(fixture.debugElement.query(By.directive(IssueTagsStub))).toBeNull();
    });

    it('leaves the state of the agent run to the bar above it', () => {
        expect(byTestId(render(), 'issue-head-run')).toBeNull();
    });

    it.each([
        ['issue-head-meta', IssueInfoSection.Properties],
        ['issue-head-assignee', IssueInfoSection.Properties],
        ['issue-head-details', IssueInfoSection.Properties],
        ['issue-head-description', IssueInfoSection.Description]
    ])('%s asks for %s', (id, section) => {
        const host = render();
        const requests: IssueDetailsRequest[] = [];
        fixture.componentInstance.detailsRequested.subscribe(request => requests.push(request));
        const button = byTestId(host, id) as HTMLElement;

        button.click();

        expect(requests).toEqual([{ section, origin: button }]);
        expect(button.getAttribute('aria-haspopup')).toBe('dialog');
    });

    it('does not overflow at 320 px', async () => {
        await page.viewport(320, 700);
        const host = render({
            issue: { ...ISSUE, title: 'x'.repeat(90), idsTag: [5, 6, 7] },
            usersMap: new Map([[1, Fixtures.user({ idUser: 1, name: 'N'.repeat(40) })]])
        });
        const title = host.querySelector('h1') as HTMLElement;
        const tags = host.querySelector('app-issue-tags') as HTMLElement;
        // As wide as two tags and the count of the rest, which the stub does not draw.
        tags.style.cssText = 'display: inline-block; width: 150px; height: 20px';
        const lineHeight = parseFloat(getComputedStyle(title).lineHeight);

        expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
        expect(title.getBoundingClientRect().height).toBeLessThanOrEqual(lineHeight * 2 + 1);
        expect(tags.getBoundingClientRect().right).toBeLessThanOrEqual(
            host.getBoundingClientRect().right
        );
        // The name of the assignee gives way; the tags stay on its line.
        expect(tags.getBoundingClientRect().top).toBeLessThan(
            (byTestId(host, 'issue-head-assignee') as HTMLElement).getBoundingClientRect().bottom
        );
    });

    it('has buttons a finger can hit and stays short', () => {
        const host = render();

        for (const id of ['issue-head-description', 'issue-head-details', 'issue-head-assignee']) {
            expect(byTestId(host, id)?.getBoundingClientRect().height).toBeGreaterThanOrEqual(40);
        }
        expect(host.getBoundingClientRect().height).toBeLessThanOrEqual(200);
    });

    it('reads in words, not in translation keys', () => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        const host = render();

        expect(byTestId(host, 'issue-head-details')?.textContent?.trim()).toBe('Details');
        expect(byTestId(host, 'issue-head-description')?.textContent?.trim()).toBe('Description');
        expect(byTestId(host, 'issue-head-meta')?.getAttribute('aria-label')).toBe(
            'Type Bug, state New, severity High. Edit in Details'
        );
        expect(byTestId(host, 'issue-head-assignee')?.getAttribute('aria-label')).toBe(
            'Assigned to Ada. Edit in Details'
        );
    });
});
