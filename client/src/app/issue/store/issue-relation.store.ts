import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
    EMPTY,
    Observable,
    Subject,
    catchError,
    debounceTime,
    expand,
    filter,
    map,
    merge,
    of,
    scan,
    switchMap,
    take,
    tap
} from 'rxjs';
import { NoticeAction } from 'src/app/shared/notice/constant/notice-action.enum';
import { NoticeService } from 'src/app/shared/notice/notice.service';
import { IssueRelationApi } from '../api/issue-relation.api.service';
import { RelationKind } from '../constants/relation-kind.enum';
import { RelationGroupConverter } from '../converter/relation-group.converter';
import { IssueRelationRef, ReadIssueRelationDto } from '../model/issue-relation.model';

const RELOAD_DELAY_MS = 300;
const MAX_ANCESTORS = 10;

interface OpenTask {
    idProject: number;
    idIssuePublic: number;
}

/** The relations of the open task and the path of its parents, kept up to date by notices. */
@Injectable()
export class IssueRelationStore {
    private readonly api = inject(IssueRelationApi);
    private readonly notice = inject(NoticeService);

    private task: OpenTask | null = null;
    private readonly opened$ = new Subject<void>();
    private readonly changed$ = new Subject<void>();

    private readonly relationState = signal<ReadIssueRelationDto[]>([]);
    private readonly ancestorState = signal<IssueRelationRef[]>([]);
    private readonly loadedState = signal(false);

    public readonly relations = this.relationState.asReadonly();
    /** From the topmost task down to the parent of the open one. */
    public readonly ancestors = this.ancestorState.asReadonly();
    public readonly hasLoaded = this.loadedState.asReadonly();

    public constructor() {
        const destroyRef = inject(DestroyRef);
        merge(this.opened$, this.changed$.pipe(debounceTime(RELOAD_DELAY_MS)))
            .pipe(
                switchMap(() => (this.task ? this.load$(this.task) : EMPTY)),
                takeUntilDestroyed(destroyRef)
            )
            .subscribe();

        this.notice.issue$
            .pipe(
                filter(
                    ({ action, payload }) =>
                        payload.idProject === this.task?.idProject &&
                        this.isShown(payload.idIssuePublic) &&
                        !(
                            action === NoticeAction.Delete &&
                            payload.idIssuePublic === this.task.idIssuePublic
                        )
                ),
                takeUntilDestroyed(destroyRef)
            )
            .subscribe(() => this.changed$.next());

        this.notice.relation$
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(({ action, payload }) => this.onRelationNotice(action, payload));
    }

    public open(idProject: number, idIssuePublic: number): void {
        if (this.task?.idProject === idProject && this.task.idIssuePublic === idIssuePublic) {
            return;
        }
        this.task = { idProject, idIssuePublic };
        this.relationState.set([]);
        this.ancestorState.set([]);
        this.loadedState.set(false);
        this.opened$.next();
    }

    private onRelationNotice(action: NoticeAction, views: ReadIssueRelationDto[]): void {
        const touching = views.filter(
            view =>
                view.idProject === this.task?.idProject &&
                (this.isShown(view.from.idIssuePublic) || this.isShown(view.to.idIssuePublic))
        );
        if (touching.length === 0) {
            return;
        }
        const ids = new Set(touching.map(view => view.idIssueRelation));
        const own = action === NoticeAction.Delete ? [] : touching.filter(view => this.isOwn(view));
        this.relationState.update(relations => [
            ...relations.filter(relation => !ids.has(relation.idIssueRelation)),
            ...own
        ]);
        this.changed$.next();
    }

    private load$({ idProject, idIssuePublic }: OpenTask): Observable<unknown> {
        return this.api.loadForIssue$(idProject, idIssuePublic).pipe(
            tap(relations => {
                this.relationState.set(relations);
                this.loadedState.set(true);
            }),
            switchMap(relations => this.loadAncestors$(idProject, idIssuePublic, relations)),
            tap(ancestors => this.ancestorState.set(ancestors)),
            catchError(() => EMPTY)
        );
    }

    private loadAncestors$(
        idProject: number,
        idIssuePublic: number,
        relations: ReadIssueRelationDto[]
    ): Observable<IssueRelationRef[]> {
        const seen = new Set([idIssuePublic]);
        const parentOf = (
            views: ReadIssueRelationDto[],
            idChild: number
        ): IssueRelationRef | null => {
            const parent = views.find(
                view =>
                    RelationGroupConverter.kindOf(view) === RelationKind.Parent &&
                    RelationGroupConverter.ownerOf(view).idIssuePublic === idChild
            )?.from;
            if (!parent || seen.has(parent.idIssuePublic)) {
                return null;
            }
            seen.add(parent.idIssuePublic);
            return parent;
        };
        const first = parentOf(relations, idIssuePublic);
        if (!first) {
            return of([]);
        }
        return of(first).pipe(
            expand(child =>
                this.api.loadForIssue$(idProject, child.idIssuePublic).pipe(
                    map(views => parentOf(views, child.idIssuePublic)),
                    filter(parent => parent !== null),
                    catchError(() => EMPTY)
                )
            ),
            take(MAX_ANCESTORS),
            scan((path: IssueRelationRef[], ancestor) => [ancestor, ...path], [])
        );
    }

    private isOwn(view: ReadIssueRelationDto): boolean {
        return RelationGroupConverter.ownerOf(view).idIssuePublic === this.task?.idIssuePublic;
    }

    private isShown(idIssuePublic: number): boolean {
        return (
            this.task?.idIssuePublic === idIssuePublic ||
            this.ancestorState().some(ref => ref.idIssuePublic === idIssuePublic) ||
            this.relationState().some(
                view =>
                    view.from.idIssuePublic === idIssuePublic ||
                    view.to.idIssuePublic === idIssuePublic
            )
        );
    }
}
