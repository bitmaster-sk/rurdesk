import {
    Component,
    Directive,
    Provider,
    Type,
    forwardRef,
    input,
    output,
    signal
} from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ControlValueAccessor, NG_VALUE_ACCESSOR, ReactiveFormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { NEVER, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { AgentRun } from 'src/app/agent/model/agent-run.model';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { IssueTypeStore } from 'src/app/issue-type/store/issue-type.store';
import { IssueApi } from 'src/app/issue/api/issue.api.service';
import { MrDiffApi } from 'src/app/issue/api/mr-diff.api.service';
import { IssueInfoSection } from 'src/app/issue/constants/issue-info-section.enum';
import { Issue } from 'src/app/issue/model/issue.model';
import { PinApi } from 'src/app/pin/api/pin.api.service';
import { GitIntegrationApi } from 'src/app/project/api/git-integration.api.service';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { ProjectStore } from 'src/app/project/project.store';
import { AclStore } from 'src/app/project/store/acl.store';
import { SeverityStore } from 'src/app/severity/store/severity.store';
import { SecDurationPipe } from 'src/app/shared/duration/sec-duration.pipe';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { TrackerService } from 'src/app/shared/tracker/tracker.service';
import { StateStore } from 'src/app/state/store/state.store';
import { TagStore } from 'src/app/tag/store/tag.store';
import { UiMenuItem } from 'src/app/ui/components/menu/menu-item.model';
import { UiModule } from 'src/app/ui/ui.module';
import en from 'src/assets/i18n/en.json';
import { Fixtures } from 'src/testing/fixtures';
import { sheetBackdrop, sheetPane } from 'src/testing/sheet';
import {
    IssueBreadcrumbStub,
    IssueRelationsPanelStub,
    MessageBodyStub,
    MessageEditorStub,
    TablerIconStub,
    TagInputStub
} from 'src/testing/stubs';
import { IssueInfoComponent } from './issue-info.component';
import 'src/tailwind.css';
import 'src/styles.scss';

function accessor(stub: () => Type<unknown>): Provider[] {
    return [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(stub), multi: true }];
}

@Directive()
abstract class DropdownStub implements ControlValueAccessor {
    public readonly inputId = input('');

    public writeValue(): void {
        return;
    }

    public registerOnChange(): void {
        return;
    }

    public registerOnTouched(): void {
        return;
    }
}

const CONTROL =
    '<div class="stub-control" style="height: 44px" [attr.id]="inputId() || null"></div>';

@Component({
    selector: 'app-issue-type-dropdown',
    template: CONTROL,
    providers: accessor(() => IssueTypeDropdownStub)
})
class IssueTypeDropdownStub extends DropdownStub {
    public readonly issueTypes = input<unknown>(null);
}

@Component({
    selector: 'app-state-dropdown',
    template: CONTROL,
    providers: accessor(() => StateDropdownStub)
})
class StateDropdownStub extends DropdownStub {
    public readonly states = input<unknown>(null);
}

@Component({
    selector: 'app-severity-dropdown',
    template: CONTROL,
    providers: accessor(() => SeverityDropdownStub)
})
class SeverityDropdownStub extends DropdownStub {
    public readonly severities = input<unknown>(null);
}

@Component({
    selector: 'app-user-dropdown',
    template: CONTROL,
    providers: accessor(() => UserDropdownStub)
})
class UserDropdownStub extends DropdownStub {
    public readonly users = input<unknown>(null);
    public readonly hasAgentFeatures = input(false);
    public readonly idProject = input<number | null>(null);
    public readonly idIssuePublic = input<number | null>(null);
    public readonly agentRunCreated = output<unknown>();
}

@Component({ selector: 'app-tracker', template: '' })
class TrackerStub {
    public readonly issue = input<unknown>(null);
    public readonly project = input<unknown>(null);
    public readonly inputId = input('');
    public readonly trackAdded = output<unknown>();
}

@Component({ selector: 'app-issue-custom-fields', template: '' })
class IssueCustomFieldsStub {
    public readonly issue = input<unknown>(null);
    public readonly project = input<unknown>(null);
    public readonly isNewIssue = input(false);
    public readonly idPrefix = input('');
    public readonly edited = output<void>();
    public readonly valuesChange = output<unknown>();
    public readonly missingRequiredChange = output<boolean>();
}

@Component({ selector: 'app-quality-panel', template: '' })
class QualityPanelStub {
    public readonly idProject = input<unknown>(null);
    public readonly idIssue = input<unknown>(null);
    public readonly title = input<unknown>(null);
    public readonly description = input<unknown>(null);
    public readonly titleChanged = output<string>();
    public readonly descriptionChanged = output<string>();
}

@Component({ selector: 'app-issue-participants', template: '' })
class IssueParticipantsStub {
    public readonly idProject = input<unknown>(null);
    public readonly idIssue = input<unknown>(null);
    public readonly idIssuePublic = input<unknown>(null);
    public readonly members = input<unknown>(null);
    public readonly currentUserId = input<unknown>(null);
}

@Component({ selector: 'app-issue-wiki-panel', template: '' })
class IssueWikiPanelStub {
    public readonly idProject = input<unknown>(null);
    public readonly idIssue = input<unknown>(null);
    public readonly canEdit = input(false);
}

@Component({ selector: 'app-agent-run-card', template: '' })
class AgentRunCardStub {
    public readonly run = input<unknown>(null);
    public readonly usersMap = input<unknown>(null);
    public readonly idAssignee = input<unknown>(null);
    public readonly cancelRun = output<void>();
    public readonly continueRun = output<void>();
    public readonly restartRun = output<void>();
    public readonly assignBackRun = output<void>();
}

@Component({ selector: 'app-mr-status-pill', template: '' })
class MrStatusPillStub {
    public readonly status = input<unknown>(null);
}

@Component({ selector: 'app-diff-viewer', template: '' })
class DiffViewerStub {
    public readonly diff = input<unknown>(null);
    public readonly loading = input(false);
    public readonly fileLinkBuilder = input<unknown>(null);
    public readonly fileContentLoader = input<unknown>(null);
    public readonly isCompact = input(false);
}

@Component({ selector: 'app-mr-link-picker', template: '' })
class MrLinkPickerStub {
    public readonly idProject = input<unknown>(null);
    public readonly idGitIntegration = input<unknown>(null);
    public readonly mrId = input<unknown>(null);
    public readonly linked = output<unknown>();
    public readonly cancelled = output<void>();
}

const ISSUE = Fixtures.issue({
    idIssue: 10,
    idIssuePublic: 42,
    idProject: 7,
    title: 'Some issue',
    description: 'Existing text'
});
const LINKED: Issue = { ...ISSUE, idGitIntegration: 3, mrId: '15' };
const RUN_WITH_PR: AgentRun = { ...Fixtures.agentRun(), prUrl: 'https://git.example/pr/15' };

@Component({
    standalone: false,
    template: `
        <app-issue-info
            [issue]="issue()"
            [project]="project"
            [agentRun]="run()"
            [section]="section()"
        />
    `
})
class HostComponent {
    public readonly issue = signal<Issue>(ISSUE);
    public readonly run = signal<AgentRun | null>(null);
    public readonly section = signal<IssueInfoSection | null>(null);
    public readonly project = { idProject: 7, name: 'p' };
}

/** The form as the page of a phone holds it: inside the Details sheet. */
@Component({
    standalone: false,
    template: `
        <button #opener type="button" class="opener" (click)="sheet.show(opener)">open</button>
        <ui-popover #sheet>
            <app-issue-info [issue]="issue" [project]="project" [section]="section" />
        </ui-popover>
    `
})
class SheetHostComponent {
    public readonly issue = ISSUE;
    public readonly project = { idProject: 7, name: 'p' };
    public readonly section = IssueInfoSection.Properties;
}

/** The description in something short that scrolls, like the body of the Details. */
@Component({
    standalone: false,
    template: `
        <div class="scroller" style="height: 150px; overflow: auto">
            <app-issue-info [issue]="issue" [project]="project" [section]="section" />
        </div>
    `
})
class ScrollHostComponent {
    public readonly issue = ISSUE;
    public readonly project = { idProject: 7, name: 'p' };
    public readonly section = IssueInfoSection.Description;
}

/** What each section owns; a selector outside its section must not be in the DOM. */
const BLOCKS: Record<IssueInfoSection, string[]> = {
    [IssueInfoSection.Properties]: [
        '#issue-title',
        'app-tag-input',
        '.field-grid',
        '.manipulation-details',
        'app-quality-panel'
    ],
    [IssueInfoSection.Description]: ['.issue-description'],
    [IssueInfoSection.Development]: ['.pr-panel', 'app-agent-run-card'],
    [IssueInfoSection.Related]: [
        'app-issue-relations-panel',
        'app-issue-wiki-panel',
        'app-issue-participants'
    ]
};

describe('IssueInfoComponent sections (browser)', () => {
    let apiUpdate$: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        apiUpdate$ = vi.fn().mockReturnValue(of(ISSUE));
        await TestBed.configureTestingModule({
            declarations: [
                HostComponent,
                SheetHostComponent,
                ScrollHostComponent,
                IssueInfoComponent,
                SecDurationPipe
            ],
            imports: [
                ReactiveFormsModule,
                TranslateModule.forRoot(),
                UiModule,
                TablerIconStub,
                MessageBodyStub,
                MessageEditorStub,
                TagInputStub,
                IssueTypeDropdownStub,
                StateDropdownStub,
                SeverityDropdownStub,
                UserDropdownStub,
                TrackerStub,
                IssueCustomFieldsStub,
                QualityPanelStub,
                IssueRelationsPanelStub,
                IssueBreadcrumbStub,
                IssueParticipantsStub,
                IssueWikiPanelStub,
                AgentRunCardStub,
                MrStatusPillStub,
                DiffViewerStub,
                MrLinkPickerStub
            ],
            providers: [
                provideNoopAnimations(),
                { provide: IssueApi, useValue: { update$: apiUpdate$ } },
                { provide: StateStore, useValue: { statesByProject$: () => of([]) } },
                { provide: SeverityStore, useValue: { severitiesByProject$: () => of([]) } },
                { provide: IssueTypeStore, useValue: { issueTypesByProject$: () => of([]) } },
                {
                    provide: TagStore,
                    useValue: { tagsByProject$: () => of([]), isDeleted: () => false }
                },
                {
                    provide: ProjectMemberStore,
                    useValue: { users$: of([]), usersMap$: of(new Map()) }
                },
                { provide: ProjectStore, useValue: { project$: of({ idProject: 7, name: 'p' }) } },
                { provide: AuthStore, useValue: { getUser: () => ({ idUser: 1 }) } },
                {
                    provide: AclStore,
                    useValue: {
                        canCreateIssue: () => true,
                        canDeleteIssue: () => true,
                        canUpdateIssue: () => true,
                        canManageTag: () => false
                    }
                },
                { provide: PinApi, useValue: { insert$: () => NEVER } },
                { provide: MrDiffApi, useValue: { loadStatus$: () => NEVER, load$: () => NEVER } },
                { provide: GitIntegrationApi, useValue: { loadOne$: () => NEVER } },
                { provide: NoticeService, useValue: { mrStatus$: NEVER } },
                {
                    provide: TrackerService,
                    useValue: { tracksChanged$: NEVER, loadTracks$: () => NEVER }
                },
                { provide: Router, useValue: { navigate: vi.fn() } }
            ]
        }).compileComponents();
    });

    async function render(
        configure?: (host: HostComponent) => void
    ): Promise<ComponentFixture<HostComponent>> {
        const fixture = TestBed.createComponent(HostComponent);
        configure?.(fixture.componentInstance);
        fixture.detectChanges();
        await fixture.whenStable();
        return fixture;
    }

    function el(fixture: ComponentFixture<unknown>): HTMLElement {
        return fixture.nativeElement as HTMLElement;
    }

    function info(fixture: ComponentFixture<HostComponent>): IssueInfoComponent {
        return fixture.debugElement.query(By.directive(IssueInfoComponent))
            .componentInstance as IssueInfoComponent;
    }

    function linkPrAction(fixture: ComponentFixture<HostComponent>): UiMenuItem | undefined {
        return info(fixture)
            .actions()
            .find(item => item.icon === 'git-pull-request');
    }

    it('renders everything without a section', async () => {
        const fixture = await render(host => host.run.set(Fixtures.agentRun()));

        for (const selector of Object.values(BLOCKS).flat()) {
            expect(el(fixture).querySelector(selector), selector).not.toBeNull();
        }
        expect(el(fixture).querySelector('tabler-icon[icon="settings"]')).not.toBeNull();
        expect(el(fixture).querySelector('.issue-info--phone')).toBeNull();
    });

    it.each(Object.values(IssueInfoSection))('renders only the blocks of %s', async section => {
        const fixture = await render(host => {
            host.run.set(Fixtures.agentRun());
            host.section.set(section);
        });

        for (const owner of Object.values(IssueInfoSection)) {
            for (const selector of BLOCKS[owner]) {
                expect(!!el(fixture).querySelector(selector), `${selector} in ${section}`).toBe(
                    owner === section
                );
            }
        }
    });

    it('has no gear button in a section and keeps the title in Properties', async () => {
        const fixture = await render(host => host.section.set(IssueInfoSection.Properties));

        expect(el(fixture).querySelector('tabler-icon[icon="settings"]')).toBeNull();
        expect(el(fixture).querySelector<HTMLInputElement>('#issue-title')?.value).toBe(
            'Some issue'
        );
    });

    it('puts the PR before the run in Development', async () => {
        const fixture = await render(host => {
            host.run.set(Fixtures.agentRun());
            host.section.set(IssueInfoSection.Development);
        });

        const prBlock = el(fixture).querySelector('.pr-panel')?.parentElement;
        expect(prBlock?.classList).toContain('order-first');
    });

    it('keeps the order of the computer without a section', async () => {
        const fixture = await render(host => host.run.set(Fixtures.agentRun()));

        expect(el(fixture).querySelector('.order-first')).toBeNull();
        expect(el(fixture).querySelector('.order-last')).toBeNull();
    });

    it('puts the relations before the other panels', async () => {
        const isBefore = (fixture: ComponentFixture<HostComponent>, selector: string): boolean => {
            const top = (tag: string) =>
                el(fixture).querySelector(tag)!.getBoundingClientRect().top;
            return (
                top('app-issue-relations-panel') <= top(selector) &&
                el(fixture)
                    .querySelector('app-issue-relations-panel')!
                    .compareDocumentPosition(el(fixture).querySelector(selector)!) ===
                    Node.DOCUMENT_POSITION_FOLLOWING
            );
        };
        const wide = await render();
        expect(isBefore(wide, 'app-quality-panel')).toBe(true);
        expect(isBefore(wide, 'app-issue-wiki-panel')).toBe(true);
        wide.destroy();

        const phone = await render(host => host.section.set(IssueInfoSection.Related));
        expect(isBefore(phone, 'app-issue-wiki-panel')).toBe(true);
        expect(isBefore(phone, 'app-issue-participants')).toBe(true);
    });

    it('shows the path of parents above the title on a computer only', async () => {
        const wide = await render();
        const path = el(wide).querySelector('app-issue-breadcrumb')!;
        expect(path.compareDocumentPosition(el(wide).querySelector('#issue-title')!)).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING
        );
        wide.destroy();

        const phone = await render(host => host.section.set(IssueInfoSection.Properties));
        expect(el(phone).querySelector('app-issue-breadcrumb')).toBeNull();
    });

    it('puts the wiki before the participants in Related', async () => {
        const fixture = await render(host => host.section.set(IssueInfoSection.Related));

        const participants = el(fixture).querySelector('app-issue-participants')?.parentElement;
        expect(participants?.classList).toContain('order-last');
    });

    it('has development with a run or a linked PR only', async () => {
        const fixture = await render();
        expect(info(fixture).hasDevelopment()).toBe(false);

        fixture.componentInstance.run.set(Fixtures.agentRun());
        fixture.detectChanges();
        expect(info(fixture).hasDevelopment()).toBe(true);

        fixture.componentInstance.run.set(null);
        fixture.componentInstance.issue.set(LINKED);
        fixture.detectChanges();
        expect(info(fixture).hasDevelopment()).toBe(true);
    });

    it('offers Link pull request in the actions only on a phone without development', async () => {
        const fixture = await render();
        expect(linkPrAction(fixture)).toBeUndefined();

        fixture.componentInstance.section.set(IssueInfoSection.Properties);
        fixture.detectChanges();
        expect(linkPrAction(fixture)).toBeDefined();

        fixture.componentInstance.issue.set(LINKED);
        fixture.detectChanges();
        expect(linkPrAction(fixture)).toBeUndefined();
    });

    it('opens the link picker from the Link pull request action', async () => {
        const fixture = await render(host => host.section.set(IssueInfoSection.Properties));
        expect(el(fixture).querySelector('app-mr-link-picker')).toBeNull();

        linkPrAction(fixture)?.command?.();
        fixture.detectChanges();

        expect(el(fixture).querySelector('app-mr-link-picker')).not.toBeNull();
    });

    it('saves the description from the editor on a phone', async () => {
        const fixture = await render(host => host.section.set(IssueInfoSection.Description));
        expect(el(fixture).querySelector('app-message-editor')).toBeNull();

        el(fixture).querySelector<HTMLElement>('[data-testid="description-edit"] button')?.click();
        fixture.detectChanges();
        const editor = fixture.debugElement.query(By.directive(MessageEditorStub))
            .componentInstance as MessageEditorStub;
        expect(editor.message()).toBe('Existing text');

        editor.typed = 'new text';
        el(fixture).querySelector<HTMLElement>('[data-testid="description-save"] button')?.click();
        fixture.detectChanges();

        expect(apiUpdate$).toHaveBeenCalledTimes(1);
        expect(apiUpdate$).toHaveBeenCalledWith(
            7,
            42,
            expect.objectContaining({ description: 'new text' })
        );
        expect(el(fixture).querySelector('app-message-editor')).toBeNull();
    });

    it('cannot save an empty description on a phone', async () => {
        const fixture = await render(host => host.section.set(IssueInfoSection.Description));
        el(fixture).querySelector<HTMLElement>('[data-testid="description-edit"] button')?.click();
        fixture.detectChanges();
        const editor = fixture.debugElement.query(By.directive(MessageEditorStub))
            .componentInstance as MessageEditorStub;
        const save = (): HTMLButtonElement =>
            el(fixture).querySelector<HTMLButtonElement>(
                '[data-testid="description-save"] button'
            )!;
        expect(save().disabled).toBe(false);

        editor.isEmpty.set(true);
        fixture.detectChanges();

        expect(save().disabled).toBe(true);
    });

    it('leaves the description as it was when the editor is cancelled', async () => {
        const fixture = await render(host => host.section.set(IssueInfoSection.Description));
        el(fixture).querySelector<HTMLElement>('[data-testid="description-edit"] button')?.click();
        fixture.detectChanges();

        el(fixture)
            .querySelector<HTMLElement>('[data-testid="description-cancel"] button')
            ?.click();
        fixture.detectChanges();

        expect(apiUpdate$).not.toHaveBeenCalled();
        expect(el(fixture).querySelector('app-message-editor')).toBeNull();
    });

    it('puts the actions of the description under its text, never inside the editor', async () => {
        const fixture = await render(host => host.section.set(IssueInfoSection.Description));
        const bottomOf = (selector: string): number =>
            el(fixture).querySelector(selector)!.getBoundingClientRect().bottom;
        const topOf = (testId: string): number =>
            el(fixture).querySelector(`[data-testid="${testId}"]`)!.getBoundingClientRect().top;

        expect(topOf('description-edit')).toBeGreaterThanOrEqual(bottomOf('.description-preview'));

        el(fixture).querySelector<HTMLElement>('[data-testid="description-edit"] button')?.click();
        fixture.detectChanges();
        const editor = fixture.debugElement.query(By.directive(MessageEditorStub))
            .componentInstance as MessageEditorStub;

        expect(editor.disableSendButton()).toBe(true);
        expect(editor.disableCancelButton()).toBe(true);
        expect(topOf('description-save')).toBeGreaterThanOrEqual(bottomOf('app-message-editor'));
        expect(topOf('description-cancel')).toBe(topOf('description-save'));
    });

    it('keeps the actions of a long description in reach while it is scrolled', async () => {
        await page.viewport(390, 700);
        const fixture = TestBed.createComponent(ScrollHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        const scroller = el(fixture).querySelector('.scroller') as HTMLElement;
        const edit = el(fixture).querySelector('[data-testid="description-edit"]') as HTMLElement;

        expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
        expect(scroller.scrollTop).toBe(0);
        expect(edit.getBoundingClientRect().bottom).toBeLessThanOrEqual(
            scroller.getBoundingClientRect().bottom
        );
        await page.viewport(1280, 800);
    });

    it('a tap on the description does not open the editor on a phone', async () => {
        const fixture = await render(host => host.section.set(IssueInfoSection.Description));
        const preview = el(fixture).querySelector<HTMLElement>('.description-preview');

        for (const type of ['mousedown', 'mouseup', 'click']) {
            preview?.dispatchEvent(
                new MouseEvent(type, { clientX: 10, clientY: 10, bubbles: true })
            );
        }
        fixture.detectChanges();

        expect(preview).not.toBeNull();
        expect(el(fixture).querySelector('app-message-editor')).toBeNull();
    });

    it('lays a property out as one row that fits a phone', async () => {
        await page.viewport(390, 844);
        const fixture = await render(host => host.section.set(IssueInfoSection.Properties));
        const middle = (node: Element | null): number => {
            const rect = (node as HTMLElement).getBoundingClientRect();
            return rect.top + rect.height / 2;
        };
        const label = el(fixture).querySelector('label[for="issue-state"]');
        const control = el(fixture).querySelector('#issue-state');
        const form = el(fixture).querySelector('.issue-info') as HTMLElement;

        expect(Math.abs(middle(label) - middle(control))).toBeLessThan(8);
        expect((label as HTMLElement).getBoundingClientRect().right).toBeLessThanOrEqual(
            (control as HTMLElement).getBoundingClientRect().left
        );
        expect(form.scrollWidth).toBeLessThanOrEqual(form.clientWidth);
        await page.viewport(1280, 800);
    });

    it('saves a typed title when the sheet is closed by a tap outside', async () => {
        await page.viewport(390, 844);
        const fixture = TestBed.createComponent(SheetHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.opener')?.click();
        fixture.detectChanges();
        await fixture.whenStable();
        const title = sheetPane()?.querySelector('#issue-title') as HTMLInputElement;

        title.focus();
        title.value = 'Typed on a phone';
        title.dispatchEvent(new Event('input', { bubbles: true }));
        expect(apiUpdate$).not.toHaveBeenCalled();
        // A tap outside takes the focus from the field before it closes the sheet.
        title.blur();
        sheetBackdrop()?.click();
        fixture.detectChanges();

        expect(sheetPane()).toBeNull();
        expect(apiUpdate$).toHaveBeenCalledTimes(1);
        expect(apiUpdate$).toHaveBeenCalledWith(
            7,
            42,
            expect.objectContaining({ title: 'Typed on a phone' })
        );
        await page.viewport(1280, 800);
    });

    it('gives the pull request a head a finger can hit, with the status beside its name', async () => {
        // Keys instead of words are too long to say anything about a narrow head.
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        for (const width of [320, 390]) {
            await page.viewport(width, 700);
            const fixture = await render(host => {
                host.issue.set(LINKED);
                host.run.set(RUN_WITH_PR);
                host.section.set(IssueInfoSection.Development);
            });
            const header = el(fixture).querySelector('.pr-panel__header') as HTMLElement;
            const title = el(fixture).querySelector('.pr-panel__title') as HTMLElement;
            const pill = el(fixture).querySelector('app-mr-status-pill') as HTMLElement;
            const form = el(fixture).querySelector('.issue-info') as HTMLElement;
            // As wide as the badge of a merged pull request, which the stub does not draw.
            pill.style.cssText = 'display: inline-block; width: 57px; height: 19px';

            expect(header.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
            // Like the head of the agent run under it: name and status share a line.
            expect(pill.getBoundingClientRect().top).toBeLessThan(
                title.getBoundingClientRect().bottom
            );
            expect(pill.getBoundingClientRect().left).toBeGreaterThanOrEqual(
                title.getBoundingClientRect().right
            );
            expect(form.scrollWidth).toBeLessThanOrEqual(form.clientWidth);
            fixture.destroy();
        }
        await page.viewport(1280, 800);
    });

    it('keeps the whole head of a merged pull request on one line of a common phone', async () => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        await page.viewport(360, 700);
        const fixture = await render(host => {
            host.issue.set(LINKED);
            host.run.set(RUN_WITH_PR);
            host.section.set(IssueInfoSection.Development);
        });
        const pill = el(fixture).querySelector('app-mr-status-pill') as HTMLElement;
        pill.style.cssText = 'display: inline-block; width: 57px; height: 19px';
        expect(el(fixture).querySelector('.pr-panel__view-link')).not.toBeNull();
        const title = el(fixture).querySelector('.pr-panel__title') as HTMLElement;
        const actions = el(fixture).querySelector('.pr-panel__actions') as HTMLElement;

        expect(actions.getBoundingClientRect().top).toBeLessThan(
            title.getBoundingClientRect().bottom
        );
        await page.viewport(1280, 800);
    });

    it('saves a typed title when the sheet is closed by Escape, which takes no focus', async () => {
        await page.viewport(390, 844);
        const fixture = TestBed.createComponent(SheetHostComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.opener')?.click();
        fixture.detectChanges();
        await fixture.whenStable();
        const title = sheetPane()?.querySelector('#issue-title') as HTMLInputElement;
        title.focus();
        title.value = 'Typed, then Escape';
        title.dispatchEvent(new Event('input', { bubbles: true }));

        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();

        expect(sheetPane()).toBeNull();
        expect(apiUpdate$).toHaveBeenCalledWith(
            7,
            42,
            expect.objectContaining({ title: 'Typed, then Escape' })
        );
        await page.viewport(1280, 800);
    });

    it('keeps a description being written while another section is shown', async () => {
        const fixture = await render(host => host.section.set(IssueInfoSection.Description));
        el(fixture).querySelector<HTMLElement>('[data-testid="description-edit"] button')?.click();
        fixture.detectChanges();
        const editor = fixture.debugElement.query(
            By.directive(MessageEditorStub)
        ).componentInstance;

        fixture.componentInstance.section.set(IssueInfoSection.Properties);
        fixture.detectChanges();
        const hidden = el(fixture).querySelector('.issue-description') as HTMLElement;
        expect(getComputedStyle(hidden).display).toBe('none');
        expect(el(fixture).querySelector('#issue-title')).not.toBeNull();

        fixture.componentInstance.section.set(IssueInfoSection.Description);
        fixture.detectChanges();

        expect(fixture.debugElement.query(By.directive(MessageEditorStub)).componentInstance).toBe(
            editor
        );
        expect(
            getComputedStyle(el(fixture).querySelector('.issue-description') as Element).display
        ).not.toBe('none');
    });

    it('keeps a value being typed when it is handed the task it has just saved', async () => {
        const saved: Issue = { ...ISSUE, points: 3 };
        apiUpdate$.mockReturnValue(of(saved));
        const fixture = await render(host => host.section.set(IssueInfoSection.Properties));
        info(fixture).form.controls.points.setValue(3);
        fixture.detectChanges();
        expect(info(fixture).currentIssue()).toBe(saved);
        const title = el(fixture).querySelector('#issue-title') as HTMLInputElement;
        title.focus();
        title.value = 'Still typing';
        title.dispatchEvent(new Event('input', { bubbles: true }));

        fixture.componentInstance.issue.set(saved);
        fixture.detectChanges();

        expect((el(fixture).querySelector('#issue-title') as HTMLInputElement).value).toBe(
            'Still typing'
        );
        title.dispatchEvent(new Event('blur'));
        expect(apiUpdate$).toHaveBeenLastCalledWith(
            7,
            42,
            expect.objectContaining({ title: 'Still typing', points: 3 })
        );
    });

    it('gives every control of the properties one height and one text size on a phone', async () => {
        await page.viewport(390, 844);
        const fixture = await render(host => host.section.set(IssueInfoSection.Properties));
        const form = el(fixture).querySelector('.issue-info') as HTMLElement;
        const estimate = el(fixture).querySelector('#issue-estimated') as HTMLElement;
        const title = el(fixture).querySelector('#issue-title') as HTMLElement;

        // Selects, date pickers and custom fields size themselves by these two tokens.
        expect(getComputedStyle(form).getPropertyValue('--ui-input-min-height').trim()).toBe(
            '44px'
        );
        expect(getComputedStyle(form).getPropertyValue('--ui-input-font-size').trim()).toBe('16px');
        for (const input of [estimate, title]) {
            expect(input.getBoundingClientRect().height).toBe(44);
            expect(getComputedStyle(input).fontSize).toBe('16px');
        }
        await page.viewport(1280, 800);
    });
});
