import { Component, Pipe, PipeTransform, input, output, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { provideTablerIcons } from '@tabler/icons-angular';
import { NEVER, of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { AgentThinkingApi } from 'src/app/agent/api/agent-thinking.api.service';
import { User } from 'src/app/auth/model/user.model';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { IssueTypeStore } from 'src/app/issue-type/store/issue-type.store';
import { IssueHistoryApi } from 'src/app/issue/api/issue-history.api.service';
import { ISSUE_ICONS } from 'src/app/issue/constants/issue-icons.constant';
import { MessageApi } from 'src/app/message/api/message.api.service';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { SeverityStore } from 'src/app/severity/store/severity.store';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { Track } from 'src/app/shared/tracker/model/track.model';
import { TrackerService } from 'src/app/shared/tracker/tracker.service';
import { StateStore } from 'src/app/state/store/state.store';
import { TagStore } from 'src/app/tag/store/tag.store';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
import { UiModule } from 'src/app/ui/ui.module';
import { WikiApi } from 'src/app/wiki/api/wiki.api.service';
import en from 'src/assets/i18n/en.json';
import { sheetPane } from 'src/testing/sheet';
import { AgentFeedbackBarStub, MessageEditorStub, TablerIconStub } from 'src/testing/stubs';
import { IssueActivityFeedComponent } from './issue-activity-feed.component';

@Pipe({ name: 'date', standalone: false })
class StubDatePipe implements PipeTransform {
    public transform(value: unknown): string {
        return String(value);
    }
}

@Component({ selector: 'app-activity-comment-item', template: '' })
class ActivityCommentItemStub {
    public readonly message = input<unknown>(undefined);
    public readonly isOwnMessage = input(false);
    public readonly isEditing = input(false);
    public readonly threads = input<unknown[]>([]);
    public readonly draft = input<unknown>(null);
    public readonly expandedThreads = input<unknown>(undefined);
    public readonly unreadByThread = input<unknown>(undefined);
    public readonly currentUserId = input<unknown>(undefined);
    public readonly idThreadMessageEdit = input<unknown>(undefined);
    public readonly agentRun = input<unknown>(undefined);
    public readonly isLatestPlanForStage = input(false);
    public readonly candidates = input<unknown>(undefined);
    public readonly mentionCandidates = input<User[]>([]);
    public readonly editRequest = output<void>();
    public readonly editSave = output<string>();
    public readonly editCancel = output<void>();
    public readonly anchorRequest = output<unknown>();
    public readonly draftSend = output<string>();
    public readonly draftCancel = output<void>();
    public readonly threadToggle = output<number>();
    public readonly threadReply = output<unknown>();
    public readonly threadEditRequest = output<unknown>();
    public readonly threadEditSave = output<{ message: never; text: string }>();
    public readonly threadEditCancel = output<void>();
    public readonly approveMockup = output<string>();
}

@Component({ selector: 'app-activity-time-item', template: '' })
class ActivityTimeItemStub {
    public readonly track = input<unknown>(undefined);
    public readonly user = input<unknown>(undefined);
}

const CREATOR: User = { idUser: 2, name: 'Ann', email: '', colorAvatarBg: '' };
const COMMENT = { idMessage: 1, creator: CREATOR, createdAt: new Date(1), message: 'hello' };
const TRACK: Track = {
    idTrack: 7,
    idUser: 2,
    idIssue: 1,
    idIssuePublic: 31,
    idProject: 10,
    issueTitle: 'Task',
    tracked: 600,
    startAt: new Date('2026-09-08T10:00:00Z'),
    endAt: new Date('2026-09-08T10:10:00Z'),
    note: null
};

describe('IssueActivityFeedComponent filter on a phone (browser)', () => {
    let fixture: ComponentFixture<IssueActivityFeedComponent>;
    let isPhone: ReturnType<typeof signal<boolean>>;

    beforeEach(async () => {
        isPhone = signal(true);
        await TestBed.configureTestingModule({
            declarations: [IssueActivityFeedComponent, StubDatePipe],
            imports: [
                TranslateModule.forRoot(),
                UiModule,
                MessageEditorStub,
                AgentFeedbackBarStub,
                TablerIconStub,
                ActivityCommentItemStub,
                ActivityTimeItemStub
            ],
            providers: [
                provideNoopAnimations(),
                provideRouter([]),
                // The menu draws the icons of the filters; they must be registered for the module.
                provideTablerIcons(ISSUE_ICONS),
                { provide: UiViewportService, useValue: { isPhone, isTablet: signal(false) } },
                { provide: AgentThinkingApi, useValue: { load$: () => NEVER } },
                {
                    provide: IssueHistoryApi,
                    useValue: { load$: () => of({ history: [], users: [] }) }
                },
                { provide: StateStore, useValue: { statesMapByProject$: () => NEVER } },
                { provide: SeverityStore, useValue: { severitiesMap$: NEVER } },
                { provide: IssueTypeStore, useValue: { issueTypesMap$: NEVER } },
                { provide: TagStore, useValue: { tagsMap$: NEVER } },
                { provide: WikiApi, useValue: { loadIssueProposals$: () => of([]) } },
                {
                    provide: MessageApi,
                    useValue: { load$: () => of([COMMENT]), markRead$: () => of(undefined) }
                },
                {
                    provide: TrackerService,
                    useValue: { loadTracks$: () => of([TRACK]), tracksChanged$: NEVER }
                },
                {
                    provide: NoticeService,
                    useValue: {
                        Message: NEVER,
                        agentThinking$: NEVER,
                        wikiProposal$: NEVER,
                        issue$: NEVER,
                        relation$: NEVER
                    }
                },
                {
                    provide: ProjectMemberStore,
                    useValue: { load: () => undefined, usersMap$: of(new Map()) }
                },
                {
                    provide: AuthStore,
                    useValue: { user: signal(CREATOR), getUser: () => CREATOR }
                }
            ]
        }).compileComponents();
    });

    async function render(): Promise<HTMLElement> {
        fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.detectChanges();
        await fixture.whenStable();
        return fixture.nativeElement as HTMLElement;
    }

    function filterButton(el: HTMLElement): HTMLElement {
        return el.querySelector('[data-testid="feed-filter"]') as HTMLElement;
    }

    function options(): HTMLElement[] {
        return Array.from(sheetPane()?.querySelectorAll('[role="menuitemradio"]') ?? []);
    }

    async function pick(el: HTMLElement, label: string): Promise<void> {
        filterButton(el).click();
        fixture.detectChanges();
        await fixture.whenStable();
        options()
            .find(option => option.textContent?.trim() === label)
            ?.click();
        fixture.detectChanges();
        await fixture.whenStable();
    }

    function shown(): string[] {
        return fixture.componentInstance.filteredItems().map(item => item.type);
    }

    it('shows one filter button instead of the chips', async () => {
        const el = await render();

        expect(el.querySelectorAll('.chip').length).toBe(0);
        expect(filterButton(el)).not.toBeNull();
        expect(el.querySelector('.feed-title')?.textContent?.trim()).toBe('ISSUE.DETAIL.ACTIVITY');
    });

    it('offers the five filters with All chosen', async () => {
        const el = await render();

        filterButton(el).click();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(options().map(option => option.textContent?.trim())).toEqual([
            'ISSUE.DETAIL.FILTER_ALL',
            'ISSUE.DETAIL.FILTER_COMMENTS',
            'ISSUE.DETAIL.FILTER_TIME',
            'ISSUE.DETAIL.FILTER_ATTACHMENTS',
            'ISSUE.HISTORY.FILTER'
        ]);
        expect(options().map(option => option.getAttribute('aria-checked'))).toEqual([
            'true',
            'false',
            'false',
            'false',
            'false'
        ]);
    });

    it('picking Comments shows only comments and marks it', async () => {
        const el = await render();
        expect(shown()).toEqual(['comment', 'time']);

        await pick(el, 'ISSUE.DETAIL.FILTER_COMMENTS');

        expect(shown()).toEqual(['comment']);
        expect(filterButton(el).textContent).toContain('ISSUE.DETAIL.FILTER_COMMENTS');
        filterButton(el).click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(
            options().find(option => option.getAttribute('aria-checked') === 'true')?.textContent
        ).toContain('ISSUE.DETAIL.FILTER_COMMENTS');
    });

    it('picking another filter replaces the first', async () => {
        const el = await render();
        await pick(el, 'ISSUE.DETAIL.FILTER_COMMENTS');

        await pick(el, 'ISSUE.DETAIL.FILTER_TIME');

        expect(shown()).toEqual(['time']);
        expect([...fixture.componentInstance.activeFilters()]).toEqual(['time']);
    });

    it('All clears the filter', async () => {
        const el = await render();
        await pick(el, 'ISSUE.DETAIL.FILTER_TIME');

        await pick(el, 'ISSUE.DETAIL.FILTER_ALL');

        expect(shown()).toEqual(['comment', 'time']);
        expect(filterButton(el).textContent).toContain('ISSUE.DETAIL.FILTER_ALL');
    });

    it('names the first of several filters set on a computer', async () => {
        const el = await render();
        fixture.componentInstance.setFilter('time');
        fixture.componentInstance.setFilter('comment');
        fixture.detectChanges();

        expect(filterButton(el).textContent).toContain('ISSUE.DETAIL.FILTER_COMMENTS');
    });

    it('still shows five chips that toggle independently above a phone', async () => {
        isPhone.set(false);
        const el = await render();
        const chips = Array.from(el.querySelectorAll<HTMLElement>('.chip'));

        expect(chips.map(chip => chip.textContent?.trim())).toEqual([
            'ISSUE.DETAIL.FILTER_ALL',
            'ISSUE.DETAIL.FILTER_COMMENTS',
            'ISSUE.DETAIL.FILTER_TIME',
            'ISSUE.DETAIL.FILTER_ATTACHMENTS',
            'ISSUE.HISTORY.FILTER'
        ]);
        expect(el.querySelector('[data-testid="feed-filter"]')).toBeNull();

        chips[1].click();
        chips[2].click();
        fixture.detectChanges();

        expect([...fixture.componentInstance.activeFilters()].sort()).toEqual(['comment', 'time']);
        expect(chips[1].getAttribute('aria-pressed')).toBe('true');
        expect(chips[2].getAttribute('aria-pressed')).toBe('true');
    });

    it('reads in words, not in translation keys', async () => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', en);
        translate.use('en');
        const el = await render();

        expect(el.querySelector('.feed-title')?.textContent?.trim()).toBe('Activity');
        expect(filterButton(el).textContent?.trim()).toBe('All');
        expect(filterButton(el).getAttribute('aria-label')).toBe('Show: All');
        filterButton(el).click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(options().map(option => option.textContent?.trim())).toEqual([
            'All',
            'Comments',
            'Time',
            'Attachments',
            'History'
        ]);
    });
});
