import { CdkDragMove } from '@angular/cdk/drag-drop';
import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    OnDestroy,
    computed,
    inject,
    input,
    output,
    signal
} from '@angular/core';
import { WikiAgentAccess } from '../../constants/wiki-agent-access.enum';
import { WikiSpaceKind } from '../../constants/wiki-space-kind.enum';
import { WikiTreeDropKind } from '../../constants/wiki-tree-drop-kind.enum';
import { WikiTreeConverter } from '../../converter/wiki-tree.converter';
import { WikiTreeDrop, WikiTreeEntry, WikiTreeRow } from '../../entity/wiki-tree-entry.entity';
import { WikiMoveRequest } from '../../model/wiki-save.model';

export interface WikiTreeMove extends WikiMoveRequest {
    idPage: number;
}

/** What the tree shows for the current drop: a line, a highlighted row or a denied row. */
interface WikiTreeDropMark {
    idPage: number | null;
    kind: WikiTreeDropKind | null;
    isAllowed: boolean;
}

/** How long a page is held over a collapsed folder before the folder opens. */
const EXPAND_HOLD_MS = 600;

@Component({
    selector: 'app-wiki-tree',
    templateUrl: './wiki-tree.component.html',
    styleUrls: ['./wiki-tree.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class WikiTreeComponent implements OnDestroy {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    public readonly entries = input.required<WikiTreeEntry[]>();
    public readonly idProject = input.required<number>();
    public readonly spaceKind = input.required<WikiSpaceKind>();
    public readonly activeIdPage = input<number | null>(null);
    public readonly idHomePage = input<number | null>(null);
    public readonly expanded = input<ReadonlySet<number>>(new Set());
    public readonly canEdit = input(false);

    public readonly toggled = output<number>();
    public readonly moved = output<WikiTreeMove>();

    protected readonly AgentAccess = WikiAgentAccess;
    protected readonly DropKind = WikiTreeDropKind;

    protected readonly idDragged = signal<number | null>(null);
    private readonly drop = signal<WikiTreeDrop | null>(null);
    private expandTimer: ReturnType<typeof setTimeout> | null = null;
    private idExpanding: number | null = null;

    /** The dragged page's subpages fold while it moves; the saved expanded state stays. */
    protected readonly rows = computed<WikiTreeRow[]>(() =>
        WikiTreeConverter.toRows(this.entries(), this.expanded(), this.idDragged())
    );

    protected readonly mark = computed<WikiTreeDropMark | null>(() => {
        const drop = this.drop();
        const idDragged = this.idDragged();
        if (!drop || idDragged === null) {
            return null;
        }
        if (!WikiTreeConverter.isDropAllowed(this.entries(), idDragged, drop)) {
            return { idPage: drop.idPage, kind: null, isAllowed: false };
        }
        if (!WikiTreeConverter.toMove(this.entries(), this.expanded(), idDragged, drop)) {
            return null;
        }
        const row = this.rows().find(candidate => candidate.entry.node.idPage === drop.idPage);
        if (drop.kind === WikiTreeDropKind.After && row?.isOpen) {
            // The first child: the line goes above it.
            return {
                idPage: row.entry.children[0].node.idPage,
                kind: WikiTreeDropKind.Before,
                isAllowed: true
            };
        }
        return { ...drop, isAllowed: true };
    });

    public ngOnDestroy(): void {
        this.stopExpandTimer();
    }

    protected link(entry: WikiTreeEntry): (string | number)[] {
        return ['/project', this.idProject(), 'wiki', this.spaceKind(), entry.node.slug];
    }

    protected iconOf(row: WikiTreeRow): string {
        if (row.entry.children.length > 0) {
            return row.isOpen ? 'folder-open' : 'folder';
        }
        return row.entry.node.idPage === this.idHomePage() ? 'home' : 'file-text';
    }

    protected isMarked(row: WikiTreeRow, kind: WikiTreeDropKind | null): boolean {
        const mark = this.mark();
        return (
            !!mark &&
            mark.idPage === row.entry.node.idPage &&
            (kind === null ? !mark.isAllowed : mark.isAllowed && mark.kind === kind)
        );
    }

    protected isEndMarked(): boolean {
        return this.mark()?.kind === WikiTreeDropKind.End;
    }

    protected onToggle(event: Event, entry: WikiTreeEntry): void {
        event.preventDefault();
        event.stopPropagation();
        this.toggled.emit(entry.node.idPage);
    }

    protected onDragStarted(idPage: number): void {
        this.idDragged.set(idPage);
    }

    protected onDragMoved(event: CdkDragMove<WikiTreeEntry>): void {
        const { x, y } = event.pointerPosition;
        const drop = this.dropAt(x, y, event.source.getPlaceholderElement());
        this.drop.set(drop);
        this.scheduleExpand(drop);
    }

    protected onDropped(): void {
        const idDragged = this.idDragged();
        const drop = this.drop();
        const move =
            idDragged !== null && drop
                ? WikiTreeConverter.toMove(this.entries(), this.expanded(), idDragged, drop)
                : null;
        this.endDrag();
        if (idDragged !== null && move) {
            this.moved.emit({ idPage: idDragged, ...move });
        }
    }

    /** CDK ends the drag before the list reports the drop, so only the timer stops here. */
    protected onDragEnded(): void {
        this.stopExpandTimer();
    }

    private endDrag(): void {
        this.stopExpandTimer();
        this.drop.set(null);
        this.idDragged.set(null);
    }

    private dropAt(x: number, y: number, placeholder: HTMLElement): WikiTreeDrop | null {
        const host = this.host.nativeElement;
        const own = placeholder.getBoundingClientRect();
        const isOverOwnRow = y >= own.top && y < own.bottom && x >= own.left && x < own.right;
        // The placeholder takes no pointer events, so the own row is found by its box.
        const element = isOverOwnRow
            ? placeholder
            : document
                  .elementsFromPoint(x, y)
                  .find(
                      (candidate): candidate is HTMLElement =>
                          candidate instanceof HTMLElement &&
                          host.contains(candidate) &&
                          (candidate.dataset['idPage'] !== undefined ||
                              candidate.dataset['dropEnd'] !== undefined)
                  );
        if (!element) {
            return null;
        }
        if (element.dataset['dropEnd'] !== undefined) {
            return { idPage: null, kind: WikiTreeDropKind.End };
        }
        const rect = element.getBoundingClientRect();
        return {
            idPage: Number(element.dataset['idPage']),
            kind: WikiTreeConverter.toDropKind((y - rect.top) / rect.height)
        };
    }

    private scheduleExpand(drop: WikiTreeDrop | null): void {
        const row = this.rows().find(candidate => candidate.entry.node.idPage === drop?.idPage);
        const idFolder =
            drop?.kind === WikiTreeDropKind.Into &&
            row &&
            !row.isOpen &&
            row.entry.children.length > 0 &&
            row.entry.node.idPage !== this.idDragged()
                ? row.entry.node.idPage
                : null;
        if (idFolder === this.idExpanding) {
            return;
        }
        this.stopExpandTimer();
        if (idFolder === null) {
            return;
        }
        this.idExpanding = idFolder;
        this.expandTimer = setTimeout(() => {
            this.expandTimer = null;
            this.idExpanding = null;
            if (!this.expanded().has(idFolder)) {
                this.toggled.emit(idFolder);
            }
        }, EXPAND_HOLD_MS);
    }

    private stopExpandTimer(): void {
        if (this.expandTimer !== null) {
            clearTimeout(this.expandTimer);
        }
        this.expandTimer = null;
        this.idExpanding = null;
    }
}
