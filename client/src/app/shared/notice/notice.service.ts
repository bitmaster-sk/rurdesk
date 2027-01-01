import { PlatformLocation } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { Message } from 'src/app/message/model/message.model';
import { Notification } from 'src/app/notification/model/notification.model';
import { ReadIssueRelationDto } from 'src/app/issue/model/issue-relation.model';
import { Issue } from 'src/app/issue/model/issue.model';
import { AuthTokenStore } from 'src/app/auth/store/auth-token.store';
import { IssueParticipantModel } from 'src/app/issue/model/issue-participant.model';
import { NoticeSubject } from './constant/notice-subject.enum';
import { NoticeAction } from './constant/notice-action.enum';
import { CustomField } from 'src/app/custom-field/model/custom-field.model';
import { Tag } from 'src/app/tag/model/tag.model';
import { MrStatusNotice } from './model/mr-status-notice.model';
import { Notice } from './model/notice.model';
import { WikiSavedNotice } from 'src/app/wiki/model/wiki-page.model';
import { WikiProposalNotice } from 'src/app/wiki/model/wiki-proposal.model';
import { Release } from 'src/app/release/model/release.model';
import {
    AgentConversationMessageNotice,
    AgentConversationStateNotice,
    AgentConversationTurnNotice
} from 'src/app/agent-dialogue/model/agent-conversation.model';
import { AgentActivityItem } from 'src/app/agent-ops/model/agent-activity.model';
import { AgentFleetNotice } from 'src/app/agent-ops/model/agent-fleet.model';
import { AgentRunListNotice } from 'src/app/agent-ops/model/agent-run-list.model';

@Injectable({
    providedIn: 'root'
})
export class NoticeService {
    private readonly location = inject(PlatformLocation);
    private readonly tokenStore = inject(AuthTokenStore);

    public Message: Subject<Notice<Message>> = new Subject<Notice<Message>>();

    private notificationSubject = new Subject<Notice<Notification>>();
    public notification$: Observable<Notice<Notification>> =
        this.notificationSubject.asObservable();

    private relationSubject = new Subject<Notice<ReadIssueRelationDto[]>>();
    public relation$: Observable<Notice<ReadIssueRelationDto[]>> =
        this.relationSubject.asObservable();

    /** Publishes a relation this client has just changed, on the stream the WebSocket feeds. */
    public emitRelation(relations: ReadIssueRelationDto[], action: NoticeAction): void {
        this.relationSubject.next({ subject: NoticeSubject.Relation, action, payload: relations });
    }

    private issueSubject = new Subject<Notice<Issue>>();
    public issue$: Observable<Notice<Issue>> = this.issueSubject.asObservable();

    /** Publish an issue change locally so open views (e.g. the task detail) refresh immediately,
     *  on the same stream the WebSocket feeds — used for out-of-band mutations like command-palette
     *  actions, where the server may not echo the change back to the acting client. */
    public emitIssue(issue: Issue, action: NoticeAction = NoticeAction.Update): void {
        this.issueSubject.next({ subject: NoticeSubject.Issue, action, payload: issue });
    }

    private agentRunSubject = new Subject<Notice<unknown>>();
    public agentRun$: Observable<Notice<unknown>> = this.agentRunSubject.asObservable();

    private agentStatsSubject = new Subject<Notice<unknown>>();
    public agentStats$: Observable<Notice<unknown>> = this.agentStatsSubject.asObservable();

    private agentThinkingSubject = new Subject<Notice<unknown>>();
    public agentThinking$: Observable<Notice<unknown>> = this.agentThinkingSubject.asObservable();

    private agentConversationSubject = new Subject<Notice<AgentConversationMessageNotice>>();
    public agentConversation$: Observable<Notice<AgentConversationMessageNotice>> =
        this.agentConversationSubject.asObservable();

    private agentConversationTurnSubject = new Subject<Notice<AgentConversationTurnNotice>>();
    public agentConversationTurn$: Observable<Notice<AgentConversationTurnNotice>> =
        this.agentConversationTurnSubject.asObservable();

    private agentConversationStateSubject = new Subject<Notice<AgentConversationStateNotice>>();
    public agentConversationState$: Observable<Notice<AgentConversationStateNotice>> =
        this.agentConversationStateSubject.asObservable();

    private agentFleetSubject = new Subject<Notice<AgentFleetNotice>>();
    public agentFleet$: Observable<Notice<AgentFleetNotice>> =
        this.agentFleetSubject.asObservable();

    private agentActivitySubject = new Subject<Notice<AgentActivityItem>>();
    public agentActivity$: Observable<Notice<AgentActivityItem>> =
        this.agentActivitySubject.asObservable();

    private agentRunListSubject = new Subject<Notice<AgentRunListNotice>>();
    public agentRunList$: Observable<Notice<AgentRunListNotice>> =
        this.agentRunListSubject.asObservable();

    private participantSubject = new Subject<
        Notice<{ idIssue: number; participants: IssueParticipantModel[] }>
    >();
    public participant$: Observable<
        Notice<{ idIssue: number; participants: IssueParticipantModel[] }>
    > = this.participantSubject.asObservable();

    private mrStatusSubject = new Subject<Notice<MrStatusNotice>>();
    public mrStatus$: Observable<Notice<MrStatusNotice>> = this.mrStatusSubject.asObservable();

    private customFieldSubject = new Subject<Notice<CustomField>>();
    public customField$: Observable<Notice<CustomField>> = this.customFieldSubject.asObservable();

    private tagSubject = new Subject<Notice<Tag>>();
    public tag$: Observable<Notice<Tag>> = this.tagSubject.asObservable();

    private wikiPageSubject = new Subject<Notice<WikiSavedNotice>>();
    public wikiPage$: Observable<Notice<WikiSavedNotice>> = this.wikiPageSubject.asObservable();

    private wikiProposalSubject = new Subject<Notice<WikiProposalNotice>>();
    public wikiProposal$: Observable<Notice<WikiProposalNotice>> =
        this.wikiProposalSubject.asObservable();

    private releaseSubject = new Subject<Notice<Release>>();
    public release$: Observable<Notice<Release>> = this.releaseSubject.asObservable();

    private openedSubject = new Subject<void>();
    /** Emits on every new connection; notices sent before it may be missing. */
    public opened$: Observable<void> = this.openedSubject.asObservable();

    private socket: WebSocket | null = null;
    private retryTimer: ReturnType<typeof setTimeout> | null = null;

    private readonly RECONNECT_DELAY = 60 * 1000;

    public constructor() {
        this.openSocket();
    }

    public reconnect(): void {
        if (this.retryTimer !== null) {
            clearTimeout(this.retryTimer);
            this.retryTimer = null;
        }
        const previous = this.socket;
        this.socket = null;
        previous?.close();
        this.openSocket();
    }

    private openSocket(): void {
        try {
            // Anonymous visitors (login page) have no token — connecting would be a
            // guaranteed 401, so wait and retry until a session exists.
            const token = this.tokenStore.getToken();
            if (!token) {
                this.openSocketWithDelay();
                return;
            }
            const protocol = this.location.protocol === 'https:' ? 'wss' : 'ws';
            // The WebSocket API cannot set an Authorization header, so the token is
            // offered as a subprotocol; the server selects the "Authorization"
            // marker to complete the handshake. Keeping localStorage as the single
            // token store avoids the cookie copy, which ignored the port and died
            // with the browser session.
            const socket = new WebSocket(
                `${protocol}://${this.location.hostname}:${this.location.port}/api/private/ws`,
                ['Authorization', token]
            );
            socket.addEventListener('open', () => this.onOpen(socket));
            socket.addEventListener('close', () => this.onClose(socket));
            socket.addEventListener('message', evt => this.onMessage(socket, evt));
            socket.addEventListener('error', this.onError.bind(this));
            this.socket = socket;
        } catch (error) {
            this.socket = null;
            console.error(error);
        }
    }

    private openSocketWithDelay(): void {
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            this.openSocket();
        }, this.RECONNECT_DELAY);
    }

    private onOpen(socket: WebSocket): void {
        if (socket === this.socket) {
            this.openedSubject.next();
        }
    }

    private onError(evt: Event): void {
        console.error(evt);
    }

    private onClose(socket: WebSocket): void {
        if (socket !== this.socket) {
            return;
        }
        this.socket = null;
        this.openSocketWithDelay();
    }

    private onMessage(socket: WebSocket, evt: MessageEvent): void {
        if (socket !== this.socket) {
            return;
        }
        const data: unknown = evt.data;
        if (typeof data !== 'string') {
            console.warn('unsupported notice');
            return;
        }
        try {
            const notice: unknown = JSON.parse(data);
            if (NoticeService.isNotice(notice)) {
                this.dispatch(notice);
            } else {
                console.warn('unsupported notice');
            }
        } catch (error) {
            console.error(error);
        }
    }

    private static isNotice(value: unknown): value is Notice<unknown> {
        if (value === null || typeof value !== 'object') {
            return false;
        }
        const notice = value as Record<string, unknown>;
        const subject = notice['subject'];
        const action = notice['action'];
        return (
            typeof subject === 'string' &&
            Object.values<string>(NoticeSubject).includes(subject) &&
            typeof action === 'string' &&
            Object.values<string>(NoticeAction).includes(action)
        );
    }

    private dispatch(notice: Notice<unknown>): void {
        switch (notice.subject) {
            case NoticeSubject.Message:
                this.Message.next(notice as Notice<Message>);
                break;
            case NoticeSubject.Notification:
                this.notificationSubject.next(notice as Notice<Notification>);
                break;
            case NoticeSubject.Relation:
                this.relationSubject.next(notice as Notice<ReadIssueRelationDto[]>);
                break;
            case NoticeSubject.Issue:
                this.issueSubject.next(notice as Notice<Issue>);
                break;
            case NoticeSubject.WikiPage:
                this.wikiPageSubject.next(notice as Notice<WikiSavedNotice>);
                break;
            case NoticeSubject.WikiProposal:
                this.wikiProposalSubject.next(notice as Notice<WikiProposalNotice>);
                break;
            case NoticeSubject.AgentRun:
                this.agentRunSubject.next(notice);
                break;
            case NoticeSubject.AgentStats:
                this.agentStatsSubject.next(notice);
                break;
            case NoticeSubject.AgentThinking:
                this.agentThinkingSubject.next(notice);
                break;
            case NoticeSubject.AgentConversation:
                this.agentConversationSubject.next(
                    notice as Notice<AgentConversationMessageNotice>
                );
                break;
            case NoticeSubject.AgentConversationTurn:
                this.agentConversationTurnSubject.next(
                    notice as Notice<AgentConversationTurnNotice>
                );
                break;
            case NoticeSubject.AgentConversationState:
                this.agentConversationStateSubject.next(
                    notice as Notice<AgentConversationStateNotice>
                );
                break;
            case NoticeSubject.AgentFleet:
                this.agentFleetSubject.next(notice as Notice<AgentFleetNotice>);
                break;
            case NoticeSubject.AgentActivity:
                this.agentActivitySubject.next(notice as Notice<AgentActivityItem>);
                break;
            case NoticeSubject.AgentRunList:
                this.agentRunListSubject.next(notice as Notice<AgentRunListNotice>);
                break;
            case NoticeSubject.Participant:
                this.participantSubject.next(
                    notice as Notice<{ idIssue: number; participants: IssueParticipantModel[] }>
                );
                break;
            case NoticeSubject.MrStatus:
                this.mrStatusSubject.next(notice as Notice<MrStatusNotice>);
                break;
            case NoticeSubject.CustomField:
                this.customFieldSubject.next(notice as Notice<CustomField>);
                break;
            case NoticeSubject.Tag:
                this.tagSubject.next(notice as Notice<Tag>);
                break;
            case NoticeSubject.Release:
                this.releaseSubject.next(notice as Notice<Release>);
                break;
            default:
                console.warn('unsupported notice');
                break;
        }
    }
}
