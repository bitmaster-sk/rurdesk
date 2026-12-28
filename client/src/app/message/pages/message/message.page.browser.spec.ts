import { afterEach, describe, it, expect, beforeEach, onTestFinished, vi } from 'vitest';
import { page } from 'vitest/browser';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Component, input, output, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { BehaviorSubject, Observable, Subject, of, throwError } from 'rxjs';
import { filter } from 'rxjs/operators';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { MessagePage } from './message.page';
import { MessageRecipientType } from '../../constant/message-recipient-type.enum';
import { ProjectMemberStore } from 'src/app/project/project-member.store';
import { TeamMemberStore } from 'src/app/team/team-member.store';
import { MessageApi } from '../../api/message.api.service';
import { MessageUnreadStore } from '../../store/message-unread.store';
import { ProjectApi } from 'src/app/project/api/project.api.service';
import { TeamApi } from 'src/app/team/api/team.api.service';
import { UserApi } from 'src/app/user/api/user.api.service';
import { AuthStore } from 'src/app/auth/store/auth.store';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeSubject } from 'src/app/shared/notice/constant/notice-subject.enum';
import { Notice } from 'src/app/shared/notice/model/notice.model';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { LinkScope } from 'src/app/link/service/link-scope.service';
import { IconMessages, IconUser, IconUsers, provideTablerIcons } from '@tabler/icons-angular';
import { MessageEditorStub, TablerIconStub } from 'src/testing/stubs';
import { UiModule } from 'src/app/ui/ui.module';
import { UiViewportService } from 'src/app/ui/service/ui-viewport.service';
// The panel's styles are global (ui.styles.scss) and not loaded by the test setup.
import 'src/app/ui/components/side-panel/side-panel.styles.scss';
// The utility classes the page is laid out with.
import 'src/tailwind.css';
import { User } from 'src/app/auth/model/user.model';
import { AvatarComponent } from 'src/app/shared/avatar/avatar.component';
import { Project } from 'src/app/project/model/project.model';
import { Team } from 'src/app/team/model/team.model';
import { Message } from '../../model/message.model';
import { MessageKeyConverter } from '../../converter/message-key.converter';
import { MessageKind } from '../../constant/message-kind.enum';

function unreadMessage(idMessage: number): Message {
    return {
        idMessage,
        message: 'hi',
        messageKind: MessageKind.Comment,
        createdAt: new Date('2026-08-01T00:00:00Z'),
        isRead: false,
        creator: { idUser: 1, name: 'Ada', email: 'ada@x.io', colorAvatarBg: '#123456' },
        idRecipient: 7,
        idMessageRecipientType: MessageRecipientType.project,
        version: 1,
        anchor: null
    };
}

@Component({ selector: 'app-message-view', template: '', standalone: true })
class MessageViewStub {
    public readonly message = input<unknown>(undefined);
    public readonly isContinuation = input<boolean>(false);
    public readonly isOwnMessage = input<boolean>(false);
    public readonly isEditing = input<boolean>(false);
    public readonly candidates = input<unknown>(undefined);
    public readonly mentionCandidates = input<User[]>([]);
    public readonly editRequest = output<void>();
    public readonly editSave = output<string>();
    public readonly editCancel = output<void>();
}

const alice: User = { idUser: 1, name: 'Alice', email: 'alice@test.com', colorAvatarBg: '#aaa' };
const bob: User = { idUser: 2, name: 'Bob', email: 'bob@test.com', colorAvatarBg: '#bbb' };
const carol: User = { idUser: 3, name: 'Carol', email: 'carol@test.com', colorAvatarBg: '#ccc' };

// Minimal param map factory
function makeParamMap(idRecipient: number, idMessageRecipientType: number) {
    return {
        get: (key: string) => {
            if (key === 'idRecipient') return String(idRecipient);
            if (key === 'idMessageRecipientType') return String(idMessageRecipientType);
            return null;
        }
    };
}

describe('MessagePage mentionCandidates', () => {
    let teamUsersSubject: BehaviorSubject<User[] | null>;
    let projectUsersSubject: BehaviorSubject<User[] | null>;
    let paramMapSubject: BehaviorSubject<{ get: (key: string) => string | null }>;
    let markRead$: (idRecipient: number, idType: number) => Observable<null>;
    let unreadSubject: BehaviorSubject<Map<string, Message[]>>;
    let projects: Project[];
    let loadMessages: (idRecipient: number, idType: number) => Observable<Message[]>;
    let teams$: Observable<Team[]>;
    let messageNotices: Subject<Notice<Message>>;

    beforeEach(async () => {
        loadMessages = () => of([]);
        markRead$ = () => of(null);
        teams$ = of([]);
        messageNotices = new Subject();
        teamUsersSubject = new BehaviorSubject<User[] | null>(null);
        projectUsersSubject = new BehaviorSubject<User[] | null>(null);
        paramMapSubject = new BehaviorSubject(makeParamMap(0, 0));
        unreadSubject = new BehaviorSubject<Map<string, Message[]>>(new Map());
        projects = [];

        const teamMemberStoreStub: Partial<TeamMemberStore> = {
            users$: teamUsersSubject.asObservable().pipe(filter((v): v is User[] => v !== null)),
            load: () => {
                /* no-op in tests */
            }
        };

        const projectMemberStoreStub: Partial<ProjectMemberStore> = {
            users$: projectUsersSubject.asObservable().pipe(filter((v): v is User[] => v !== null)),
            load: () => {
                /* no-op in tests */
            }
        };

        await TestBed.configureTestingModule({
            declarations: [MessagePage, AvatarComponent],
            imports: [
                TranslateModule.forRoot(),
                // The list of a phone leaves for /message as the window grows.
                RouterTestingModule.withRoutes([{ path: 'message', children: [] }]),
                MessageViewStub,
                MessageEditorStub,
                TablerIconStub,
                UiModule
            ],
            providers: [
                provideTablerIcons({ IconMessages, IconUsers, IconUser }),
                {
                    provide: ActivatedRoute,
                    useValue: { paramMap: paramMapSubject.asObservable() }
                },
                {
                    provide: MessageApi,
                    useValue: {
                        load$: (idRecipient: number, idType: number) =>
                            loadMessages(idRecipient, idType),
                        markRead$: (idRecipient: number, idType: number) =>
                            markRead$(idRecipient, idType)
                    }
                },
                {
                    provide: MessageUnreadStore,
                    useValue: { unread$: unreadSubject, remove: () => {} }
                },
                {
                    provide: ProjectApi,
                    useValue: { load$: () => of(projects), loadMembers$: () => of([]) }
                },
                {
                    provide: TeamApi,
                    useValue: { loadMy$: () => teams$ }
                },
                {
                    provide: UserApi,
                    useValue: { load$: () => of([alice, bob, carol]) }
                },
                {
                    provide: AuthStore,
                    useValue: {
                        user: signal<User>({
                            idUser: 99,
                            name: 'Me',
                            email: '',
                            colorAvatarBg: ''
                        }),
                        getUser: () => ({
                            idUser: 99,
                            name: 'Me',
                            email: '',
                            colorAvatarBg: ''
                        })
                    }
                },
                {
                    provide: NoticeService,
                    useValue: { Message: messageNotices }
                },
                { provide: TeamMemberStore, useValue: teamMemberStoreStub },
                { provide: ProjectMemberStore, useValue: projectMemberStoreStub }
            ]
        }).compileComponents();
    });

    function createPage(): MessagePage {
        const fixture = TestBed.createComponent(MessagePage);
        fixture.detectChanges();
        return fixture.componentInstance;
    }

    it('returns team members when conversation type is team', () => {
        // Navigate to a team conversation
        paramMapSubject.next(makeParamMap(42, MessageRecipientType.team));
        // Emit team members from the store
        teamUsersSubject.next([alice, bob]);

        const page = createPage();
        // detectChanges already called in createPage; paramMap already emitted
        expect(page.mentionCandidates()).toEqual([alice, bob]);
    });

    it('returns project members when conversation type is project', () => {
        paramMapSubject.next(makeParamMap(10, MessageRecipientType.project));
        projectUsersSubject.next([carol]);

        const page = createPage();
        expect(page.mentionCandidates()).toEqual([carol]);
    });

    it('returns [peer] when conversation type is user (DM)', () => {
        // DM to bob (idUser=2)
        paramMapSubject.next(makeParamMap(2, MessageRecipientType.user));

        const page = createPage();
        // allUsers is populated from userApi.load$() which returns [alice, bob, carol]
        expect(page.mentionCandidates()).toEqual([bob]);
    });

    it('returns [] when switching from team to unknown type', () => {
        paramMapSubject.next(makeParamMap(99, MessageRecipientType.issue));

        const page = createPage();
        expect(page.mentionCandidates()).toEqual([]);
    });

    it('updates candidates reactively when conversation switches from team to DM', () => {
        // Start on team
        paramMapSubject.next(makeParamMap(42, MessageRecipientType.team));
        teamUsersSubject.next([alice, bob]);

        const page = createPage();
        expect(page.mentionCandidates()).toEqual([alice, bob]);

        // Switch to DM with alice
        paramMapSubject.next(makeParamMap(1, MessageRecipientType.user));
        expect(page.mentionCandidates()).toEqual([alice]);
    });

    it('shows no unread badge for a conversation with nothing unread', () => {
        projects = [{ idProject: 7, name: 'Proj', color: '' }];
        paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));

        const fixture = TestBed.createComponent(MessagePage);
        fixture.detectChanges();

        expect(
            fixture.nativeElement.querySelectorAll('[data-testid="message-unread"]').length
        ).toBe(0);
    });

    it('renders the unread count of a conversation and follows later Unread emissions', () => {
        projects = [{ idProject: 7, name: 'Proj', color: '' }];
        paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));

        const fixture = TestBed.createComponent(MessagePage);
        fixture.detectChanges();

        const key = MessageKeyConverter.toUnreadKey(7, null, MessageRecipientType.project);
        unreadSubject.next(new Map([[key, [unreadMessage(1), unreadMessage(2)]]]));
        fixture.detectChanges();

        const count = fixture.nativeElement.querySelector('[data-testid="message-unread"]');
        expect(count.textContent.trim()).toBe('2');
    });

    it('renders conversation group headings via translate pipe and reacts to language changes', () => {
        const translate = TestBed.inject(TranslateService);

        projects = [{ idProject: 7, name: 'Proj', color: '' }];
        paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));

        const fixture = TestBed.createComponent(MessagePage);
        fixture.detectChanges();

        const headings = fixture.nativeElement.querySelectorAll('.ui-side-panel-section-title');
        expect(headings.length).toBe(3);
        expect(headings[0].textContent.trim()).toBe(translate.instant('PROJECT.CHATS'));
        expect(headings[1].textContent.trim()).toBe(translate.instant('TEAM.CHATS'));
        expect(headings[2].textContent.trim()).toBe(translate.instant('DIRECT.CHATS'));

        // Simulate a language switch without reloading the page
        translate.use('en');
        translate.setTranslation('sk', {
            PROJECT: { CHATS: 'Projektové chaty' },
            TEAM: { CHATS: 'Tímové chaty' },
            DIRECT: { CHATS: 'Priame správy' }
        });
        translate.use('sk');
        fixture.detectChanges();

        const newHeadings = fixture.nativeElement.querySelectorAll('.ui-side-panel-section-title');
        expect(newHeadings[0].textContent.trim()).toBe('Projektové chaty');
        expect(newHeadings[1].textContent.trim()).toBe('Tímové chaty');
        expect(newHeadings[2].textContent.trim()).toBe('Priame správy');
    });

    it('provides the project id to the link scope in a project chat', () => {
        paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));

        const fixture = TestBed.createComponent(MessagePage);
        fixture.detectChanges();

        expect(fixture.debugElement.injector.get(LinkScope).idProject()).toBe(7);
    });

    it('clears the link scope in team and DM chats and refills it when switching back', () => {
        paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));
        const fixture = TestBed.createComponent(MessagePage);
        fixture.detectChanges();
        const linkScope = fixture.debugElement.injector.get(LinkScope);
        expect(linkScope.idProject()).toBe(7);

        paramMapSubject.next(makeParamMap(42, MessageRecipientType.team));
        expect(linkScope.idProject()).toBeNull();

        paramMapSubject.next(makeParamMap(1, MessageRecipientType.user));
        expect(linkScope.idProject()).toBeNull();

        paramMapSubject.next(makeParamMap(9, MessageRecipientType.project));
        expect(linkScope.idProject()).toBe(9);
    });

    function renderChats(): {
        element: HTMLElement;
        detect: () => void;
        filter: (text: string) => void;
    } {
        projects = [
            { idProject: 7, name: 'Apollo', color: '' },
            { idProject: 8, name: 'Gemini', color: '' }
        ];
        paramMapSubject.next(makeParamMap(8, MessageRecipientType.project));
        const fixture = TestBed.createComponent(MessagePage);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const detect = (): void => fixture.detectChanges();
        return {
            element,
            detect,
            filter: (text: string) => {
                const input = element.querySelector<HTMLInputElement>(
                    '[data-testid="message-filter"]'
                )!;
                input.value = text;
                input.dispatchEvent(new Event('input'));
                detect();
            }
        };
    }

    function rowNames(element: HTMLElement): string[] {
        return Array.from(
            element.querySelectorAll<HTMLElement>('[data-testid="message-conversation"]')
        ).map(row => row.title);
    }

    it('filters chats by name and drops empty groups', () => {
        const { element, filter } = renderChats();
        expect(rowNames(element)).toEqual(['Apollo', 'Gemini', 'Alice', 'Bob', 'Carol']);

        filter('BO');

        expect(rowNames(element)).toEqual(['Bob']);
        expect(element.querySelectorAll('ui-side-panel-section')).toHaveLength(1);
        expect(element.querySelector('.ui-side-panel-section-title')?.textContent?.trim()).toBe(
            TestBed.inject(TranslateService).instant('DIRECT.CHATS')
        );
    });

    it('says so when no chat matches', () => {
        const { element, filter } = renderChats();
        expect(element.querySelector('[data-testid="message-filter-empty"]')).toBeNull();

        filter('zzz');

        expect(rowNames(element)).toEqual([]);
        expect(element.querySelector('[data-testid="message-filter-empty"]')).not.toBeNull();
    });

    it('shows a loader instead of "no chat matches" until the chats arrive', () => {
        const teams = new Subject<Team[]>();
        teams$ = teams;
        const { element, detect } = renderChats();
        expect(element.querySelector('[data-testid="side-panel-loading"]')).not.toBeNull();
        expect(element.querySelector('[data-testid="message-filter-empty"]')).toBeNull();

        teams.next([]);
        detect();

        expect(element.querySelector('[data-testid="side-panel-loading"]')).toBeNull();
        expect(rowNames(element)).toEqual(['Apollo', 'Gemini', 'Alice', 'Bob', 'Carol']);
    });

    it('keeps opening chats after one the user can no longer read', () => {
        const message = unreadMessage(1);
        loadMessages = idRecipient =>
            idRecipient === 5 ? throwError(() => new Error('403')) : of([message]);
        paramMapSubject.next(makeParamMap(5, MessageRecipientType.team));
        const fixture = TestBed.createComponent(MessagePage);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelectorAll('app-message-view')).toHaveLength(0);

        paramMapSubject.next(makeParamMap(8, MessageRecipientType.project));
        fixture.detectChanges();

        expect(element.querySelectorAll('app-message-view')).toHaveLength(1);
    });

    it('remembers for the next visit only a chat whose messages loaded', () => {
        const key = 'message.lastConversation';
        onTestFinished(() => localStorage.removeItem(key));
        localStorage.setItem(key, '/message/5/2/view');
        loadMessages = idRecipient =>
            idRecipient === 5 ? throwError(() => new Error('403')) : of([]);

        paramMapSubject.next(makeParamMap(5, MessageRecipientType.team));
        TestBed.createComponent(MessagePage).detectChanges();
        expect(localStorage.getItem(key)).toBeNull();

        paramMapSubject.next(makeParamMap(8, MessageRecipientType.project));
        expect(localStorage.getItem(key)).toBe('/message/8/3/view');
    });

    it('marks the open chat as the current page', () => {
        const { element } = renderChats();

        const current = element.querySelectorAll<HTMLElement>('[aria-current="page"]');
        expect(Array.from(current).map(row => row.title)).toEqual(['Gemini']);
    });

    it('names the user of a direct chat, and the next chat opened after it', () => {
        projects = [{ idProject: 7, name: 'Apollo', color: '' }];
        paramMapSubject.next(makeParamMap(bob.idUser, MessageRecipientType.user));
        const fixture = TestBed.createComponent(MessagePage);
        fixture.detectChanges();
        const name = (): string =>
            (fixture.nativeElement as HTMLElement)
                .querySelector('.channel-header-name')!
                .textContent.trim();

        expect(name()).toBe('Bob');

        paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));
        fixture.detectChanges();
        expect(name()).toBe('Apollo');

        paramMapSubject.next(makeParamMap(carol.idUser, MessageRecipientType.user));
        fixture.detectChanges();
        expect(name()).toBe('Carol');

        // A chat that is not in the list does not keep the name of the previous one.
        paramMapSubject.next(makeParamMap(404, MessageRecipientType.project));
        fixture.detectChanges();
        expect(name()).toBe('');
    });

    it('keeps the icon and the name alone in the header of a wide screen', () => {
        projects = [{ idProject: 7, name: 'Apollo', color: '' }];
        paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));
        const fixture = TestBed.createComponent(MessagePage);
        fixture.detectChanges();
        const header = (fixture.nativeElement as HTMLElement).querySelector('.channel-header')!;

        expect(header.querySelector('.channel-header-icon')).not.toBeNull();
        expect(header.querySelector('app-avatar')).toBeNull();
        expect(header.querySelector('[data-testid="message-header-kind"]')).toBeNull();
    });

    it.each([390, 1280])('spreads the chat over the whole content at %i px', async width => {
        await page.viewport(width, 844);
        onTestFinished(async () => {
            await page.viewport(1280, 800);
        });
        const root = document.documentElement;
        const tokens = { '--ui-space': '8px', '--ui-space-l': '14px' };
        Object.entries(tokens).forEach(([key, value]) => root.style.setProperty(key, value));
        onTestFinished(() => {
            Object.keys(tokens).forEach(key => root.style.removeProperty(key));
        });
        projects = [{ idProject: 7, name: 'Apollo', color: '' }];
        paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));
        const fixture = TestBed.createComponent(MessagePage);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const box = (selector: string): DOMRect =>
            element.querySelector(selector)!.getBoundingClientRect();
        const left = width === 390 ? 0 : box('ui-side-panel').right;
        const inset = width === 390 ? 8 : 14;

        for (const selector of ['.channel-header', '.message-editor']) {
            expect(box(selector).left).toBe(left);
            expect(box(selector).right).toBe(width);
        }
        expect(getComputedStyle(element.querySelector('.message-editor')!).paddingLeft).toBe(
            `${inset}px`
        );
        expect(getComputedStyle(element.querySelector('.message-editor')!).paddingRight).toBe(
            `${inset}px`
        );
    });

    describe('a direct chat', () => {
        afterEach(() => vi.useRealTimers());

        function noticeFromAlice(
            idMessage: number,
            idMessageRecipientType: MessageRecipientType
        ): Notice<Message> {
            return {
                subject: NoticeSubject.Message,
                action: NoticeAction.Create,
                payload: { ...unreadMessage(idMessage), creator: alice, idMessageRecipientType }
            };
        }

        it('takes live direct messages of the peer but not their task comments', async () => {
            vi.useFakeTimers({
                toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']
            });
            const markRead = vi.fn(() => of(null));
            markRead$ = markRead;
            paramMapSubject.next(makeParamMap(alice.idUser, MessageRecipientType.user));
            const fixture = TestBed.createComponent(MessagePage);
            const shownIds = (): number[] => {
                fixture.detectChanges();
                return fixture.debugElement
                    .queryAll(By.directive(MessageViewStub))
                    .map(view => view.componentInstance.message().idMessage);
            };
            fixture.detectChanges();
            // Opening the chat marks it read on its own.
            await vi.advanceTimersByTimeAsync(2000);
            markRead.mockClear();

            messageNotices.next(noticeFromAlice(1, MessageRecipientType.issue));
            await vi.advanceTimersByTimeAsync(2000);
            expect(shownIds()).toEqual([]);
            expect(markRead).not.toHaveBeenCalled();

            messageNotices.next(noticeFromAlice(2, MessageRecipientType.user));
            await vi.advanceTimersByTimeAsync(2000);
            expect(shownIds()).toEqual([2]);
            expect(markRead).toHaveBeenCalledOnce();
        });
    });

    describe('on a phone', () => {
        const NO_PARAMS = { get: () => null };

        beforeEach(() => page.viewport(390, 844));

        afterEach(async () => {
            vi.useRealTimers();
            await page.viewport(1280, 800);
        });

        function isShown(element: HTMLElement, selector: string): boolean {
            const found = element.querySelector(selector);
            return found !== null && found.getBoundingClientRect().width > 0;
        }

        it('shows the list alone at its own address, loads no chat and reads nothing', async () => {
            vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] });
            const loaded = vi.fn(() => of([unreadMessage(1)]));
            loadMessages = loaded;
            markRead$ = vi.fn(() => of(null));
            projects = [{ idProject: 7, name: 'Apollo', color: '' }];
            paramMapSubject.next(NO_PARAMS);

            const fixture = TestBed.createComponent(MessagePage);
            fixture.detectChanges();
            await vi.advanceTimersByTimeAsync(2000);

            const element = fixture.nativeElement as HTMLElement;
            expect(isShown(element, '[data-testid="message-conversation"]')).toBe(true);
            expect(element.querySelector('[aria-current="page"]')).toBeNull();
            expect(isShown(element, '.channel-header')).toBe(false);
            expect(loaded).not.toHaveBeenCalled();
            expect(markRead$).not.toHaveBeenCalled();
        });

        it('shows an open chat alone and links back to the list', () => {
            projects = [{ idProject: 7, name: 'Apollo', color: '' }];
            paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));

            const fixture = TestBed.createComponent(MessagePage);
            fixture.detectChanges();

            const element = fixture.nativeElement as HTMLElement;
            const back = element.querySelector('[data-testid="list-detail-back"]')!;
            expect(isShown(element, 'ui-side-panel')).toBe(false);
            expect(isShown(element, '.channel-header')).toBe(true);
            expect(back.getAttribute('aria-label')).toBe('HOME.MESSAGES');
            expect(back.getAttribute('href')).toBe('/message/list');
            expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
        });

        it.each([
            {
                kind: 'project',
                id: 7,
                type: MessageRecipientType.project,
                name: 'Apollo Core',
                label: 'MESSAGE.KIND.PROJECT',
                color: '#101010',
                initials: 'AC'
            },
            {
                kind: 'team',
                id: 42,
                type: MessageRecipientType.team,
                name: 'Backend',
                label: 'MESSAGE.KIND.TEAM',
                color: '#202020',
                initials: 'BA'
            },
            {
                kind: 'user',
                id: 2,
                type: MessageRecipientType.user,
                name: 'Bob',
                label: 'MESSAGE.KIND.DIRECT',
                color: '#bbb',
                initials: null
            }
        ])('shows the avatar of a $kind chat beside its name and kind', async chat => {
            projects = [{ idProject: 7, name: 'Apollo Core', color: '#101010' }];
            teams$ = of([{ idTeam: 42, name: 'Backend', color: '#202020' }]);
            paramMapSubject.next(makeParamMap(chat.id, chat.type));
            const fixture = TestBed.createComponent(MessagePage);
            fixture.detectChanges();
            const header = (fixture.nativeElement as HTMLElement).querySelector('.channel-header')!;
            const avatar = fixture.debugElement.query(By.directive(AvatarComponent));
            const stub = avatar.componentInstance as AvatarComponent;

            expect(stub.name()).toBe(chat.name);
            expect(stub.radius()).toBe(stub.width() / 2);
            expect(stub.bgColor()).toBe(chat.color);
            expect(stub.manualInitials() ?? null).toBe(chat.initials);
            const name = header.querySelector('.channel-header-name')!;
            const kind = header.querySelector('[data-testid="message-header-kind"]')!;
            expect(name.textContent.trim()).toBe(chat.name);
            expect(kind.textContent.trim()).toBe(chat.label);
            expect(kind.getBoundingClientRect().top).toBeGreaterThanOrEqual(
                name.getBoundingClientRect().bottom
            );
            expect(header.querySelector('.channel-header-icon')).toBeNull();
        });

        it('gives a project without a colour the primary one, like the project switcher', () => {
            const root = document.documentElement;
            root.style.setProperty('--ui-color-primary', 'rgb(1, 2, 3)');
            root.style.setProperty('--ui-color-primary-contrast', 'rgb(4, 5, 6)');
            onTestFinished(() => {
                root.style.removeProperty('--ui-color-primary');
                root.style.removeProperty('--ui-color-primary-contrast');
            });
            projects = [{ idProject: 7, name: 'Apollo', color: '' }];
            paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));
            const fixture = TestBed.createComponent(MessagePage);
            fixture.detectChanges();

            const style = getComputedStyle(
                (fixture.nativeElement as HTMLElement).querySelector('.initials-avatar')!
            );
            expect(style.backgroundColor).toBe('rgb(1, 2, 3)');
            expect(style.color).toBe('rgb(4, 5, 6)');
        });

        it('has no timer in the header', () => {
            projects = [{ idProject: 7, name: 'Apollo', color: '' }];
            paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));
            const fixture = TestBed.createComponent(MessagePage);
            fixture.detectChanges();

            expect(
                (fixture.nativeElement as HTMLElement).querySelector('app-tracker-control')
            ).toBeNull();
        });

        it('cuts a long name of a chat instead of widening the page', async () => {
            projects = [{ idProject: 7, name: 'Apollo '.repeat(40), color: '' }];
            paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));
            const fixture = TestBed.createComponent(MessagePage);
            fixture.detectChanges();
            const header = (fixture.nativeElement as HTMLElement).querySelector('.channel-header')!;

            expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
            expect(header.getBoundingClientRect().height).toBeLessThanOrEqual(72);
        });

        it.each([
            [768, '15px'],
            [769, '14px']
        ])('names the open chat at %i px in %s', async (width, size) => {
            await page.viewport(width, 844);
            const root = document.documentElement;
            root.style.setProperty('--font-size-m', '15px');
            onTestFinished(() => {
                root.style.removeProperty('--font-size-m');
            });
            projects = [{ idProject: 7, name: 'Apollo', color: '' }];
            paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));

            const fixture = TestBed.createComponent(MessagePage);
            fixture.nativeElement.style.fontSize = '14px';
            fixture.detectChanges();

            const name = (fixture.nativeElement as HTMLElement).querySelector(
                '.channel-header-name'
            )!;
            expect(getComputedStyle(name).fontSize).toBe(size);
        });

        it('opens the last chat when the window grows past a phone', async () => {
            const navigate = vi
                .spyOn(TestBed.inject(Router), 'navigateByUrl')
                .mockResolvedValue(true);
            paramMapSubject.next(NO_PARAMS);
            const fixture = TestBed.createComponent(MessagePage);
            fixture.detectChanges();
            expect(navigate).not.toHaveBeenCalled();

            await page.viewport(820, 1180);
            const viewport = TestBed.inject(UiViewportService);
            await vi.waitFor(() => expect(viewport.isPhone()).toBe(false));
            fixture.detectChanges();

            expect(navigate).toHaveBeenCalledExactlyOnceWith('/message', { replaceUrl: true });
        });

        it('stays in an open chat when the window grows past a phone', async () => {
            const navigate = vi
                .spyOn(TestBed.inject(Router), 'navigateByUrl')
                .mockResolvedValue(true);
            paramMapSubject.next(makeParamMap(7, MessageRecipientType.project));
            const fixture = TestBed.createComponent(MessagePage);
            fixture.detectChanges();

            await page.viewport(820, 1180);
            const viewport = TestBed.inject(UiViewportService);
            await vi.waitFor(() => expect(viewport.isPhone()).toBe(false));
            fixture.detectChanges();

            expect(navigate).not.toHaveBeenCalled();
        });
    });
});
