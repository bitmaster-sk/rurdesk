import { Component, Pipe, PipeTransform, input, output, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { AgentFeedbackBarStub, MessageEditorStub, TablerIconStub } from 'src/testing/stubs';
import { IssueActivityFeedComponent } from './issue-activity-feed.component';
import { User } from 'src/app/auth/model/user.model';
import { MessageApi } from 'src/app/message/api/message.api.service';
import { TrackerService } from 'src/app/shared/tracker/tracker.service';
import { Notice } from 'src/app/shared/notice/model/notice.model';
import { ReadIssueRelationDto } from 'src/app/issue/model/issue-relation.model';
import { Fixtures } from 'src/testing/fixtures';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { NEVER, Subject, of } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';
import { AgentThinkingApi } from 'src/app/agent/api/agent-thinking.api.service';
import { Track, TrackAuthor } from 'src/app/shared/tracker/model/track.model';
import { WikiApi } from 'src/app/wiki/api/wiki.api.service';
import { WikiProposalKind } from 'src/app/wiki/constants/wiki-proposal-kind.enum';
import { WikiProposalState } from 'src/app/wiki/constants/wiki-proposal-state.enum';
import { WikiSpaceKind } from 'src/app/wiki/constants/wiki-space-kind.enum';
import { WikiProposal, WikiProposalNotice } from 'src/app/wiki/model/wiki-proposal.model';
import { IssueHistoryApi } from 'src/app/issue/api/issue-history.api.service';
import { IssueHistoryField } from 'src/app/issue/constants/issue-history-field.enum';
import { IssueHistory, IssueHistoryUser } from 'src/app/issue/model/issue-history.model';
import { StateStore } from 'src/app/state/store/state.store';
import { SeverityStore } from 'src/app/severity/store/severity.store';
import { IssueTypeStore } from 'src/app/issue-type/store/issue-type.store';
import { TagStore } from 'src/app/tag/store/tag.store';

@Pipe({ name: 'date', standalone: false })
class StubDatePipe implements PipeTransform {
    public transform(v: unknown): string {
        return String(v);
    }
}

@Component({ selector: 'app-activity-comment-item', template: '', standalone: true })
class ActivityCommentItemStub {
    public readonly message = input<unknown>(undefined);
    public readonly isOwnMessage = input<boolean>(false);
    public readonly isEditing = input<boolean>(false);
    public readonly threads = input<unknown[]>([]);
    public readonly draft = input<unknown>(null);
    public readonly expandedThreads = input<unknown>(undefined);
    public readonly unreadByThread = input<unknown>(undefined);
    public readonly currentUserId = input<unknown>(undefined);
    public readonly idThreadMessageEdit = input<unknown>(undefined);
    public readonly agentRun = input<unknown>(undefined);
    public readonly isLatestPlanForStage = input<boolean>(false);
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
    public readonly approve = output<void>();
    public readonly approveMockup = output<string>();
}

@Component({
    selector: 'app-agent-thinking-row',
    template: '<div style="height: 400px"></div>',
    standalone: true
})
class AgentThinkingRowStub {
    public readonly idRun = input<number>(0);
    public readonly stage = input<unknown>(undefined);
    public readonly isLive = input<boolean>(false);
    public readonly creator = input<unknown>(undefined);
}

@Component({ selector: 'app-activity-time-item', template: '', standalone: true })
class ActivityTimeItemStub {
    public readonly track = input<unknown>(undefined);
    public readonly user = input<unknown>(undefined);
}

@Component({ selector: 'app-wiki-proposal-card', template: '', standalone: true })
class WikiProposalCardStub {
    public readonly proposal = input<unknown>(undefined);
    public readonly author = input<unknown>(undefined);
}

@Component({ selector: 'app-activity-history-item', template: '', standalone: true })
class ActivityHistoryItemStub {
    public readonly idProject = input<unknown>(undefined);
    public readonly group = input<unknown>(undefined);
    public readonly user = input<unknown>(undefined);
    public readonly lookups = input<unknown>(undefined);
}

@Component({ selector: 'app-anchor-reply-card', template: '', standalone: true })
class AnchorReplyCardStub {
    public readonly reply = input<unknown>(undefined);
    public readonly parentAuthor = input<unknown>(undefined);
    public readonly candidates = input<unknown>(undefined);
    public readonly open = output<void>();
}

function lookupStoreProviders() {
    return [
        { provide: StateStore, useValue: { statesMapByProject$: () => NEVER } },
        { provide: SeverityStore, useValue: { severitiesMap$: NEVER } },
        { provide: IssueTypeStore, useValue: { issueTypesMap$: NEVER } },
        { provide: TagStore, useValue: { tagsMap$: NEVER } }
    ];
}

function makeUser(id: number, name: string): User {
    return { idUser: id, name, email: '', colorAvatarBg: '' };
}

describe('IssueActivityFeedComponent mentionCandidates (browser)', () => {
    const stubMessage = {
        load$: () => NEVER
    };

    const stubTracker = {
        loadTracks$: () => NEVER,
        tracksChanged$: NEVER
    };

    const stubNotice = {
        Message: NEVER,
        agentThinking$: NEVER,
        wikiProposal$: NEVER,
        issue$: NEVER,
        relation$: NEVER
    };

    const stubProjectMemberStore = {
        load: () => {},
        usersMap$: NEVER
    };

    const stubUser = {
        user: signal({ idUser: 1, name: 'Me', email: '', colorAvatarBg: '' }),
        getUser: () => ({ idUser: 1, name: 'Me', email: '', colorAvatarBg: '' })
    };

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [IssueActivityFeedComponent, StubDatePipe],
            imports: [
                TranslateModule.forRoot(),
                MessageEditorStub,
                AgentFeedbackBarStub,
                TablerIconStub,
                ActivityCommentItemStub,
                ActivityTimeItemStub,
                AgentThinkingRowStub,
                WikiProposalCardStub,
                ActivityHistoryItemStub,
                AnchorReplyCardStub
            ],
            providers: [
                { provide: AgentThinkingApi, useValue: { load$: () => NEVER } },
                {
                    provide: IssueHistoryApi,
                    useValue: { load$: () => of({ history: [], users: [] }) }
                },
                ...lookupStoreProviders(),
                { provide: WikiApi, useValue: { loadIssueProposals$: () => of([]) } },
                { provide: MessageApi, useValue: stubMessage },
                { provide: TrackerService, useValue: stubTracker },
                { provide: NoticeService, useValue: stubNotice },
                { provide: ProjectMemberStore, useValue: stubProjectMemberStore },
                { provide: AuthStore, useValue: stubUser }
            ]
        }).compileComponents();
    });

    it('mentionCandidates() returns a User[] matching the values of usersMap', () => {
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.detectChanges();

        const comp = fixture.componentInstance;
        const alice = makeUser(1, 'Alice');
        const bob = makeUser(2, 'Bob');

        // Set usersMap signal directly via the protected signal.
        // The computed mentionCandidates() must reflect the same values as an array.
        (comp as unknown as { usersMap: { set: (m: Map<number, User>) => void } }).usersMap.set(
            new Map([
                [1, alice],
                [2, bob]
            ])
        );

        const candidates = comp.mentionCandidates();

        expect(candidates).toHaveLength(2);
        expect(candidates).toContain(alice);
        expect(candidates).toContain(bob);
    });

    it('keeps the thinking rows whatever the chips select', () => {
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.componentRef.setInput('agentRun', {
            idRun: 5,
            phase: 'in_progress',
            stages: [
                {
                    stage: 'design',
                    status: 'done',
                    idResultMessage: 42,
                    hasThinking: true
                }
            ]
        });
        fixture.detectChanges();

        const comp = fixture.componentInstance;
        expect(comp.thinkingRowsByMessage().get(42)).toHaveLength(1);
        expect(comp.currentAgentStage()).not.toBeNull();
        expect(fixture.nativeElement.querySelector('app-agent-thinking-row')).not.toBeNull();

        comp.setFilter('time');
        fixture.detectChanges();

        expect(comp.thinkingRowsByMessage().get(42)).toHaveLength(1);
        expect(comp.currentAgentStage()).not.toBeNull();
        expect(fixture.nativeElement.querySelector('app-agent-thinking-row')).not.toBeNull();
    });

    // The first thinking row appears before the agent has posted anything, so it
    // cannot wait for one of the agent's own messages to learn its avatar.
    it('takes the agent avatar from the members, before any agent message exists', () => {
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.componentRef.setInput('agentRun', {
            idRun: 5,
            idUserAgent: 7,
            phase: 'in_progress'
        });
        fixture.detectChanges();

        const comp = fixture.componentInstance;
        expect(comp.agentCreator()).toBeNull();

        const agent = makeUser(7, 'Kimi');
        (comp as unknown as { usersMap: { set: (m: Map<number, User>) => void } }).usersMap.set(
            new Map([[7, agent]])
        );

        expect(comp.agentCreator()).toBe(agent);
    });

    it('offers the comment, time, attachment and history chips', () => {
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.detectChanges();

        const chips = [...fixture.nativeElement.querySelectorAll('.chip')].map(
            (chip: HTMLElement) => chip.textContent.trim()
        );
        expect(chips).toEqual([
            'ISSUE.DETAIL.FILTER_ALL',
            'ISSUE.DETAIL.FILTER_COMMENTS',
            'ISSUE.DETAIL.FILTER_TIME',
            'ISSUE.DETAIL.FILTER_ATTACHMENTS',
            'ISSUE.HISTORY.FILTER'
        ]);
    });

    it('shows only comments with attachments when the attachment chip is on', async () => {
        const creator = makeUser(2, 'Ann');
        const withImage = {
            idMessage: 1,
            creator,
            createdAt: new Date(1),
            message: 'see ![shot.png](attachment:11111111-1111-1111-1111-111111111111)'
        };
        const plain = { idMessage: 2, creator, createdAt: new Date(2), message: 'no files here' };
        const inCode = {
            idMessage: 3,
            creator,
            createdAt: new Date(3),
            message: '`![shot.png](attachment:11111111-1111-1111-1111-111111111111)`'
        };
        TestBed.overrideProvider(MessageApi, {
            useValue: {
                load$: () => of([withImage, plain, inCode]),
                markRead$: () => of(undefined)
            }
        });
        TestBed.overrideProvider(TrackerService, {
            useValue: { loadTracks$: () => of([]), tracksChanged$: NEVER }
        });
        TestBed.overrideProvider(ProjectMemberStore, {
            useValue: { load: () => {}, usersMap$: of(new Map()) }
        });
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.detectChanges();
        await fixture.whenStable();

        const comp = fixture.componentInstance;
        comp.setFilter('attachment');

        expect(comp.filteredItems().map(item => item.data)).toEqual([withImage]);
    });

    it('counts the comments new for the agent whatever the chips hide', async () => {
        const person = makeUser(2, 'Ann');
        const agent = { ...makeUser(7, 'Kimi'), isAgent: true };
        const seen = {
            idMessage: 1,
            creator: person,
            createdAt: new Date(1),
            message: 'seen',
            messageKind: 'comment'
        };
        const fresh = {
            idMessage: 3,
            creator: person,
            createdAt: new Date(3),
            message: 'new',
            messageKind: 'comment'
        };
        const reply = {
            idMessage: 4,
            creator: person,
            createdAt: new Date(4),
            message: 'on a line',
            messageKind: 'comment',
            anchor: { idParentMessage: 1, anchorLineStart: 1, anchorLineEnd: 1 }
        };
        const fromAgent = {
            idMessage: 5,
            creator: agent,
            createdAt: new Date(5),
            message: 'noted',
            messageKind: 'comment'
        };
        TestBed.overrideProvider(MessageApi, {
            useValue: {
                load$: () => of([seen, fresh, reply, fromAgent]),
                markRead$: () => of(undefined)
            }
        });
        TestBed.overrideProvider(TrackerService, {
            useValue: { loadTracks$: () => of([]), tracksChanged$: NEVER }
        });
        TestBed.overrideProvider(ProjectMemberStore, {
            useValue: { load: () => {}, usersMap$: of(new Map()) }
        });
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.componentRef.setInput('agentRun', {
            idRun: 5,
            idUserAgent: 7,
            phase: 'awaiting_approval',
            idMessageSeen: 2
        });
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();

        const bar = (): AgentFeedbackBarStub =>
            fixture.debugElement.query(By.directive(AgentFeedbackBarStub)).componentInstance;
        const expected = { comments: 1, replies: 1, threads: 1 };
        expect(bar().feedback()).toEqual(expected);

        fixture.componentInstance.setFilter('time');
        fixture.detectChanges();
        expect(bar().feedback()).toEqual(expected);
    });

    it.each([
        { body: '```mockup title="A"\n<p>a</p>\n```', hasMockups: true },
        { body: 'See ```mockup\n<p>unclosed', hasMockups: false }
    ])(
        'leaves Approve to the mockup cards only when the design renders one: $hasMockups',
        async ({ body, hasMockups }) => {
            const agent = { ...makeUser(7, 'Kimi'), isAgent: true };
            const design = {
                idMessage: 1,
                creator: agent,
                createdAt: new Date(1),
                message: body,
                messageKind: 'design'
            };
            TestBed.overrideProvider(MessageApi, {
                useValue: { load$: () => of([design]), markRead$: () => of(undefined) }
            });
            TestBed.overrideProvider(TrackerService, {
                useValue: { loadTracks$: () => of([]), tracksChanged$: NEVER }
            });
            TestBed.overrideProvider(ProjectMemberStore, {
                useValue: { load: () => {}, usersMap$: of(new Map()) }
            });
            const fixture = TestBed.createComponent(IssueActivityFeedComponent);
            fixture.componentRef.setInput('idIssue', 1);
            fixture.componentRef.setInput('idIssuePublic', 31);
            fixture.componentRef.setInput('idProject', 10);
            fixture.componentRef.setInput('agentRun', {
                idRun: 5,
                idUserAgent: 7,
                phase: 'awaiting_approval',
                idMessageSeen: 1
            });
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();

            const bar: AgentFeedbackBarStub = fixture.debugElement.query(
                By.directive(AgentFeedbackBarStub)
            ).componentInstance;
            expect(bar.hasMockups()).toBe(hasMockups);
        }
    );

    it('does not offer a thinking row for a stage that produced none', () => {
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.componentRef.setInput('agentRun', {
            idRun: 5,
            phase: 'in_progress',
            stages: [{ stage: 'design', status: 'done', idResultMessage: 42, hasThinking: false }]
        });
        fixture.detectChanges();

        expect(fixture.componentInstance.thinkingRowsByMessage().size).toBe(0);
    });

    // A failed stage posts no comment, so its thinking has no comment to hang
    // under — and that is exactly the thinking a reader wants after a failure.
    it('offers a thinking row for a stage that produced no comment', () => {
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.componentRef.setInput('agentRun', {
            idRun: 5,
            phase: 'failed',
            stages: [
                {
                    stage: 'design',
                    status: 'failed',
                    idResultMessage: null,
                    hasThinking: true
                }
            ]
        });
        fixture.detectChanges();

        const comp = fixture.componentInstance;
        expect(comp.trailingThinkingRows()).toEqual([
            { stage: expect.objectContaining({ stage: 'design' }), isLive: false }
        ]);
        expect(fixture.nativeElement.querySelector('app-agent-thinking-row')).not.toBeNull();
    });

    // The live row already renders the running stage; repeating it as an orphan
    // would show the same stage twice while it works.
    it('leaves the running stage to the live row', () => {
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.componentRef.setInput('agentRun', {
            idRun: 5,
            phase: 'in_progress',
            stages: [
                {
                    stage: 'design',
                    status: 'active',
                    idResultMessage: null,
                    hasThinking: true
                }
            ]
        });
        fixture.detectChanges();

        const rows = fixture.componentInstance.trailingThinkingRows();
        expect(rows.map(row => [row.stage.stage, row.isLive])).toEqual([['design', true]]);
    });

    it('scrolls the feed down when a live thinking row appears', async () => {
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.detectChanges();
        const scroll: HTMLElement = fixture.nativeElement.querySelector('.feed-scroll');
        scroll.style.height = '100px';
        const host = fixture.nativeElement as HTMLElement;
        host.style.display = 'block';
        host.style.height = '200px';

        fixture.componentRef.setInput('agentRun', { idRun: 5, phase: 'in_progress' });
        fixture.detectChanges();
        await new Promise(resolve => setTimeout(resolve, 0));
        await new Promise(resolve => setTimeout(resolve, 50));

        expect(scroll.scrollTop).toBeGreaterThan(0);
        expect(scroll.scrollTop + scroll.clientHeight).toBeGreaterThanOrEqual(
            scroll.scrollHeight - 1
        );
    });

    it('scrolls again only when the next stage starts', async () => {
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.detectChanges();
        const scroll: HTMLElement = fixture.nativeElement.querySelector('.feed-scroll');
        scroll.style.height = '100px';
        const host = fixture.nativeElement as HTMLElement;
        host.style.display = 'block';
        host.style.height = '200px';
        const runAt = (stage: string) => ({
            idRun: 5,
            phase: 'in_progress',
            stages: [{ stage, status: 'active' }]
        });

        fixture.componentRef.setInput('agentRun', runAt('design'));
        fixture.detectChanges();
        await new Promise(resolve => setTimeout(resolve, 0));
        await new Promise(resolve => setTimeout(resolve, 50));
        scroll.scrollTop = 0;

        fixture.componentRef.setInput('agentRun', runAt('design'));
        fixture.detectChanges();
        await new Promise(resolve => setTimeout(resolve, 0));
        await new Promise(resolve => setTimeout(resolve, 50));
        expect(scroll.scrollTop).toBe(0);

        fixture.componentRef.setInput('agentRun', runAt('implementation'));
        fixture.detectChanges();
        await new Promise(resolve => setTimeout(resolve, 0));
        await new Promise(resolve => setTimeout(resolve, 50));
        expect(scroll.scrollTop).toBeGreaterThan(0);
    });

    it('does not claim there is no activity while the agent is thinking', () => {
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.componentRef.setInput('agentRun', { idRun: 5, phase: 'in_progress' });
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('.feed-empty')).toBeNull();
    });

    it('says there is no activity on an empty task', () => {
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.detectChanges();

        expect(fixture.nativeElement.querySelector('.feed-empty')).not.toBeNull();
    });

    it('mentionCandidates() returns an empty array when usersMap is empty', () => {
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.detectChanges();

        const comp = fixture.componentInstance;
        const candidates = comp.mentionCandidates();

        expect(candidates).toHaveLength(0);
    });
});

describe('IssueActivityFeedComponent track refresh (browser)', () => {
    const makeTrack = (note: string | null): Track => ({
        idTrack: 7,
        idUser: 1,
        idIssue: 1,
        idIssuePublic: 31,
        idProject: 10,
        issueTitle: 'Task',
        tracked: 600,
        startAt: new Date('2026-09-08T10:00:00Z'),
        endAt: new Date('2026-09-08T10:10:00Z'),
        note
    });

    it('shows an edited track note without a reload', async () => {
        const tracksChange$ = new Subject<boolean>();
        const tracks = [makeTrack(null)];

        await TestBed.configureTestingModule({
            declarations: [IssueActivityFeedComponent, StubDatePipe],
            imports: [
                TranslateModule.forRoot(),
                MessageEditorStub,
                AgentFeedbackBarStub,
                TablerIconStub,
                ActivityCommentItemStub,
                ActivityTimeItemStub,
                AgentThinkingRowStub,
                WikiProposalCardStub,
                ActivityHistoryItemStub
            ],
            providers: [
                { provide: AgentThinkingApi, useValue: { load$: () => NEVER } },
                {
                    provide: IssueHistoryApi,
                    useValue: { load$: () => of({ history: [], users: [] }) }
                },
                ...lookupStoreProviders(),
                { provide: WikiApi, useValue: { loadIssueProposals$: () => of([]) } },
                {
                    provide: MessageApi,
                    useValue: { load$: () => of([]), markRead$: () => of(undefined) }
                },
                {
                    provide: TrackerService,
                    useValue: {
                        loadTracks$: () => of(tracks),
                        tracksChanged$: tracksChange$.asObservable()
                    }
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
                    useValue: { load: () => {}, usersMap$: of(new Map<number, User>()) }
                },
                {
                    provide: AuthStore,
                    useValue: {
                        user: signal(makeUser(1, 'Me')),
                        getUser: () => makeUser(1, 'Me')
                    }
                }
            ]
        }).compileComponents();

        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.detectChanges();

        const timeItem = () =>
            fixture.componentInstance
                .displayItems()
                .filter(item => item.type === 'time')
                .map(item => item.data);

        expect(timeItem()).toHaveLength(1);
        expect(timeItem()[0].note).toBeNull();

        tracks[0] = makeTrack('reviewed the migration');
        tracksChange$.next(true);
        fixture.detectChanges();

        expect(timeItem()).toHaveLength(1);
        expect(timeItem()[0].note).toBe('reviewed the migration');
    });
});

describe('IssueActivityFeedComponent track author (browser)', () => {
    const AUTHOR: TrackAuthor = {
        idUser: 2,
        name: 'Kimi',
        colorAvatarBg: '#123456',
        avatarInitials: 'KI',
        isActive: true
    };

    async function renderTimeAuthor(members: Map<number, User>): Promise<unknown> {
        const track: Track = {
            idTrack: 7,
            idUser: 2,
            idIssue: 1,
            idIssuePublic: 31,
            idProject: 10,
            issueTitle: 'Task',
            tracked: 600,
            startAt: new Date('2026-09-08T10:00:00Z'),
            endAt: new Date('2026-09-08T10:10:00Z'),
            note: null,
            author: AUTHOR
        };
        await TestBed.configureTestingModule({
            declarations: [IssueActivityFeedComponent, StubDatePipe],
            imports: [
                TranslateModule.forRoot(),
                MessageEditorStub,
                AgentFeedbackBarStub,
                TablerIconStub,
                ActivityCommentItemStub,
                ActivityTimeItemStub,
                AgentThinkingRowStub,
                WikiProposalCardStub,
                ActivityHistoryItemStub,
                AnchorReplyCardStub
            ],
            providers: [
                { provide: AgentThinkingApi, useValue: { load$: () => NEVER } },
                {
                    provide: IssueHistoryApi,
                    useValue: { load$: () => of({ history: [], users: [] }) }
                },
                ...lookupStoreProviders(),
                { provide: WikiApi, useValue: { loadIssueProposals$: () => of([]) } },
                {
                    provide: MessageApi,
                    useValue: { load$: () => of([]), markRead$: () => of(undefined) }
                },
                {
                    provide: TrackerService,
                    useValue: { loadTracks$: () => of([track]), tracksChanged$: NEVER }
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
                    useValue: { load: () => {}, usersMap$: of(members) }
                },
                {
                    provide: AuthStore,
                    useValue: {
                        user: signal(makeUser(1, 'Me')),
                        getUser: () => makeUser(1, 'Me')
                    }
                }
            ]
        }).compileComponents();

        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.detectChanges();
        fixture.detectChanges();
        const item = fixture.debugElement.query(By.directive(ActivityTimeItemStub));
        return (item.componentInstance as ActivityTimeItemStub).user();
    }

    it('takes the author from the track when the author is not a project member', async () => {
        expect(await renderTimeAuthor(new Map())).toEqual(AUTHOR);
    });

    it('prefers the project member over the author sent with the track', async () => {
        const member = makeUser(2, 'Kimi member');

        expect(await renderTimeAuthor(new Map([[2, member]]))).toEqual(member);
    });
});

describe('IssueActivityFeedComponent wiki proposals (browser)', () => {
    it('shows the proposals of the task and reloads them when one of them changes', async () => {
        const proposalNotices = new Subject<{ payload: WikiProposalNotice }>();
        const proposal = (idProposal: number): WikiProposal => ({
            idProposal,
            idRun: 19,
            idUserAgent: 3,
            createBy: 3,
            authorName: 'Kimi',
            idIssue: 1,
            idIssuePublic: 1,
            issueTitle: 'Task',
            idProject: 10,
            idSpace: 2,
            spaceKind: WikiSpaceKind.Project,
            kind: WikiProposalKind.Update,
            idPage: 40,
            slug: 'runbook',
            title: 'Runbook',
            summary: '',
            body: 'new',
            idParent: null,
            parentSlug: null,
            parentTitle: null,
            reason: 'r',
            baseVersion: 1,
            agentAccess: null,
            state: WikiProposalState.Open,
            decidedBy: null,
            decidedAt: null,
            decisionNote: null,
            resultVersion: null,
            pageVersion: 1,
            pageTitle: 'Runbook',
            pageParentTitle: null,
            isPageLive: true,
            createAt: '2026-10-08T10:00:00Z',
            updateAt: '2026-10-08T10:00:00Z'
        });
        let loaded = [proposal(1)];
        const loadIssueProposals = vi.fn(() => of(loaded));

        await TestBed.configureTestingModule({
            declarations: [IssueActivityFeedComponent, StubDatePipe],
            imports: [
                TranslateModule.forRoot(),
                MessageEditorStub,
                AgentFeedbackBarStub,
                TablerIconStub,
                ActivityCommentItemStub,
                ActivityTimeItemStub,
                AgentThinkingRowStub,
                WikiProposalCardStub,
                ActivityHistoryItemStub
            ],
            providers: [
                { provide: AgentThinkingApi, useValue: { load$: () => NEVER } },
                {
                    provide: IssueHistoryApi,
                    useValue: { load$: () => of({ history: [], users: [] }) }
                },
                ...lookupStoreProviders(),
                { provide: WikiApi, useValue: { loadIssueProposals$: loadIssueProposals } },
                {
                    provide: MessageApi,
                    useValue: { load$: () => of([]), markRead$: () => of(undefined) }
                },
                {
                    provide: TrackerService,
                    useValue: { loadTracks$: () => of([]), tracksChanged$: NEVER }
                },
                {
                    provide: NoticeService,
                    useValue: {
                        Message: NEVER,
                        agentThinking$: NEVER,
                        wikiProposal$: proposalNotices.asObservable(),
                        issue$: NEVER,
                        relation$: NEVER
                    }
                },
                {
                    provide: ProjectMemberStore,
                    useValue: { load: () => {}, usersMap$: of(new Map<number, User>()) }
                },
                {
                    provide: AuthStore,
                    useValue: {
                        user: signal(makeUser(1, 'Me')),
                        getUser: () => makeUser(1, 'Me')
                    }
                }
            ]
        }).compileComponents();

        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.detectChanges();
        const cards = (): number =>
            fixture.nativeElement.querySelectorAll('app-wiki-proposal-card').length;

        expect(cards()).toBe(1);
        expect(loadIssueProposals).toHaveBeenCalledWith(1);

        loaded = [proposal(1), proposal(2)];
        proposalNotices.next({ payload: { idProject: 10, idIssue: 99 } });
        fixture.detectChanges();
        expect(cards()).toBe(1);

        proposalNotices.next({ payload: { idProject: 10, idIssue: 1 } });
        fixture.detectChanges();
        expect(cards()).toBe(2);
    });
});

describe('IssueActivityFeedComponent history (browser)', () => {
    const historyRow = (idChange: string, title: string): IssueHistory => ({
        idIssueHistory: 1,
        idChange,
        field: IssueHistoryField.Title,
        oldValue: 'Old',
        newValue: title,
        idUser: 1,
        source: 'user',
        createAt: '2026-11-10T09:00:00Z'
    });

    let issueNotices: Subject<{ payload: { idIssue: number } }>;
    let relationNotices: Subject<Pick<Notice<ReadIssueRelationDto[]>, 'payload'>>;
    let history: IssueHistory[];
    let historyUsers: IssueHistoryUser[];
    let loadHistory: ReturnType<typeof vi.fn>;

    beforeEach(async () => {
        issueNotices = new Subject();
        relationNotices = new Subject();
        history = [historyRow('a', 'First')];
        historyUsers = [];
        loadHistory = vi.fn(() => of({ history, users: historyUsers }));

        await TestBed.configureTestingModule({
            declarations: [IssueActivityFeedComponent, StubDatePipe],
            imports: [
                TranslateModule.forRoot(),
                MessageEditorStub,
                AgentFeedbackBarStub,
                TablerIconStub,
                ActivityCommentItemStub,
                ActivityTimeItemStub,
                AgentThinkingRowStub,
                WikiProposalCardStub,
                ActivityHistoryItemStub
            ],
            providers: [
                { provide: AgentThinkingApi, useValue: { load$: () => NEVER } },
                { provide: IssueHistoryApi, useValue: { load$: loadHistory } },
                ...lookupStoreProviders(),
                { provide: WikiApi, useValue: { loadIssueProposals$: () => of([]) } },
                {
                    provide: MessageApi,
                    useValue: {
                        markRead$: () => of(undefined),
                        load$: () =>
                            of([
                                {
                                    idMessage: 5,
                                    message: 'hello',
                                    createdAt: new Date('2026-11-10T08:00:00Z'),
                                    creator: makeUser(1, 'Me')
                                }
                            ])
                    }
                },
                {
                    provide: TrackerService,
                    useValue: { loadTracks$: () => of([]), tracksChanged$: NEVER }
                },
                {
                    provide: NoticeService,
                    useValue: {
                        Message: NEVER,
                        agentThinking$: NEVER,
                        wikiProposal$: NEVER,
                        issue$: issueNotices.asObservable(),
                        relation$: relationNotices.asObservable()
                    }
                },
                {
                    provide: ProjectMemberStore,
                    useValue: { load: () => {}, usersMap$: of(new Map<number, User>()) }
                },
                {
                    provide: AuthStore,
                    useValue: {
                        user: signal(makeUser(1, 'Me')),
                        getUser: () => makeUser(1, 'Me')
                    }
                }
            ]
        }).compileComponents();
    });

    function render() {
        const fixture = TestBed.createComponent(IssueActivityFeedComponent);
        fixture.componentRef.setInput('idIssue', 1);
        fixture.componentRef.setInput('idIssuePublic', 31);
        fixture.componentRef.setInput('idProject', 10);
        fixture.detectChanges();
        const el = fixture.nativeElement as HTMLElement;
        return {
            fixture,
            el,
            historyCards: () => el.querySelectorAll('app-activity-history-item').length,
            commentCards: () => el.querySelectorAll('app-activity-comment-item').length
        };
    }

    it('loads the history of the task by its public id', () => {
        const page = render();

        expect(loadHistory).toHaveBeenCalledWith(10, 31);
        expect(page.historyCards()).toBe(1);
        expect(page.commentCards()).toBe(1);
    });

    it('keeps only the history when the History chip is on', () => {
        const page = render();

        (page.el.querySelector('[data-testid="filter-history"]') as HTMLElement).click();
        page.fixture.detectChanges();

        expect(page.historyCards()).toBe(1);
        expect(page.commentCards()).toBe(0);
    });

    it('takes the author of a change from the history, not from the project members', () => {
        const author: IssueHistoryUser = {
            idUser: 1,
            name: 'Former member',
            colorAvatarBg: '#123',
            avatarInitials: null,
            isActive: true
        };
        historyUsers = [author];
        const page = render();

        const item = page.fixture.debugElement.query(By.directive(ActivityHistoryItemStub));
        expect((item.componentInstance as ActivityHistoryItemStub).user()).toEqual(author);
    });

    it('reloads the history when a relation of this task changes, not of another one', () => {
        const page = render();
        const { idIssuePublic, idProject } = page.fixture.componentInstance;
        const relation = (idFrom: number, project: number): ReadIssueRelationDto =>
            Fixtures.relation({
                idProject: project,
                from: Fixtures.relationRef({ idIssuePublic: idFrom }),
                to: Fixtures.relationRef({ idIssuePublic: 998 })
            });
        history = [historyRow('a', 'First'), historyRow('b', 'Second')];

        relationNotices.next({ payload: [relation(999, idProject())] });
        relationNotices.next({ payload: [relation(idIssuePublic(), idProject() + 1)] });
        page.fixture.detectChanges();
        expect(page.historyCards()).toBe(1);

        relationNotices.next({ payload: [relation(idIssuePublic(), idProject())] });
        page.fixture.detectChanges();
        expect(page.historyCards()).toBe(2);
    });

    it('reloads the history when this task changes, not when another one does', () => {
        const page = render();
        history = [historyRow('a', 'First'), historyRow('b', 'Second')];

        issueNotices.next({ payload: { idIssue: 99 } });
        page.fixture.detectChanges();
        expect(page.historyCards()).toBe(1);

        issueNotices.next({ payload: { idIssue: 1 } });
        page.fixture.detectChanges();
        expect(page.historyCards()).toBe(2);
    });
});
