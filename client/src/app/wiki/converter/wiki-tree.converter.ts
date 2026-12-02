import { WikiAgentAccess } from '../constants/wiki-agent-access.enum';
import { WikiSpaceKind } from '../constants/wiki-space-kind.enum';
import { WikiTreeDropKind } from '../constants/wiki-tree-drop-kind.enum';
import { WikiLinkCandidate } from '../entity/wiki-link-candidate.entity';
import { WikiPagePickGroup } from '../entity/wiki-page-pick.entity';
import { WikiParentOption } from '../entity/wiki-parent-option.entity';
import {
    WikiTreeDrop,
    WikiTreeEntry,
    WikiTreeGroups,
    WikiTreeRow
} from '../entity/wiki-tree-entry.entity';
import { WikiMoveRequest } from '../model/wiki-save.model';
import { WikiTree, WikiTreeNode } from '../model/wiki-tree.model';
import { WikiSlugConverter } from './wiki-slug.converter';

/** The upper and the lower part of a row that place a page next to it; the rest puts it inside. */
const DROP_EDGE_FRACTION = 0.25;

export abstract class WikiTreeConverter {
    public static toGroups(tree: WikiTree): WikiTreeGroups {
        const shared = tree.spaces.find(space => space.kind === WikiSpaceKind.Instance);
        const project = tree.spaces.find(space => space.kind === WikiSpaceKind.Project);
        const always = tree.nodes
            .filter(node => node.agentAccess === WikiAgentAccess.Always)
            .sort((left, right) => left.title.localeCompare(right.title));
        return {
            always,
            shared: shared ? WikiTreeConverter.toEntries(tree.nodes, shared.idSpace) : [],
            project: project ? WikiTreeConverter.toEntries(tree.nodes, project.idSpace) : []
        };
    }

    public static toEntries(nodes: WikiTreeNode[], idSpace: number): WikiTreeEntry[] {
        const inSpace = nodes.filter(node => node.idSpace === idSpace);
        const ids = new Set(inSpace.map(node => node.idPage));
        const byParent = new Map<number | null, WikiTreeNode[]>();
        for (const node of inSpace) {
            const parent = node.idParent !== null && ids.has(node.idParent) ? node.idParent : null;
            const siblings = byParent.get(parent) ?? [];
            siblings.push(node);
            byParent.set(parent, siblings);
        }
        const build = (idParent: number | null): WikiTreeEntry[] =>
            (byParent.get(idParent) ?? [])
                .sort((left, right) =>
                    left.rank === right.rank
                        ? left.idPage - right.idPage
                        : left.rank < right.rank
                          ? -1
                          : 1
                )
                .map(node => {
                    const children = build(node.idPage);
                    const descendants = children.reduce(
                        (sum, child) => sum + 1 + child.descendants,
                        0
                    );
                    return { node, children, descendants };
                });
        return build(null);
    }

    /** The visible rows; the children of `idFolded` stay hidden whatever the expanded state. */
    public static toRows(
        entries: WikiTreeEntry[],
        expanded: ReadonlySet<number>,
        idFolded: number | null = null
    ): WikiTreeRow[] {
        const rows: WikiTreeRow[] = [];
        const walk = (level: WikiTreeEntry[], depth: number): void => {
            for (const entry of level) {
                const isOpen =
                    entry.children.length > 0 &&
                    expanded.has(entry.node.idPage) &&
                    entry.node.idPage !== idFolded;
                rows.push({ entry, depth, isOpen });
                if (isOpen) {
                    walk(entry.children, depth + 1);
                }
            }
        };
        walk(entries, 0);
        return rows;
    }

    public static toDropKind(fraction: number): WikiTreeDropKind {
        if (fraction < DROP_EDGE_FRACTION) {
            return WikiTreeDropKind.Before;
        }
        if (fraction > 1 - DROP_EDGE_FRACTION) {
            return WikiTreeDropKind.After;
        }
        return WikiTreeDropKind.Into;
    }

    /** A page cannot go next to or into itself or its subpages. */
    public static isDropAllowed(
        entries: WikiTreeEntry[],
        idMoved: number,
        drop: WikiTreeDrop
    ): boolean {
        if (drop.idPage === null) {
            return true;
        }
        const moved = WikiTreeConverter.findEntry(entries, idMoved);
        const subtree = new Set<number>();
        const collect = (entry: WikiTreeEntry): void => {
            subtree.add(entry.node.idPage);
            entry.children.forEach(collect);
        };
        if (moved) {
            collect(moved);
        }
        return !subtree.has(drop.idPage);
    }

    /**
     * The move a drop asks for, or null when it is forbidden or leaves the page where it is.
     * `After` on an open folder makes the page its first child, since the line is drawn above it.
     */
    public static toMove(
        entries: WikiTreeEntry[],
        expanded: ReadonlySet<number>,
        idMoved: number,
        drop: WikiTreeDrop
    ): WikiMoveRequest | null {
        if (!WikiTreeConverter.isDropAllowed(entries, idMoved, drop)) {
            return null;
        }
        const parentOf = new Map<number, number | null>();
        const childrenOf = new Map<number | null, number[]>();
        const walk = (level: WikiTreeEntry[], idParent: number | null): void => {
            childrenOf.set(
                idParent,
                level.map(entry => entry.node.idPage)
            );
            for (const entry of level) {
                parentOf.set(entry.node.idPage, idParent);
                walk(entry.children, entry.node.idPage);
            }
        };
        walk(entries, null);
        const others = (idParent: number | null): number[] =>
            (childrenOf.get(idParent) ?? []).filter(id => id !== idMoved);

        let idParent: number | null;
        let index: number;
        const target = drop.idPage;
        const isAppend = drop.kind === WikiTreeDropKind.Into || drop.kind === WikiTreeDropKind.End;
        if (drop.kind === WikiTreeDropKind.End || target === null) {
            idParent = null;
            index = others(null).length;
        } else if (drop.kind === WikiTreeDropKind.Into) {
            idParent = target;
            index = others(target).length;
        } else if (
            drop.kind === WikiTreeDropKind.After &&
            expanded.has(target) &&
            (childrenOf.get(target)?.length ?? 0) > 0
        ) {
            idParent = target;
            index = 0;
        } else {
            idParent = parentOf.get(target) ?? null;
            index =
                others(idParent).indexOf(target) + (drop.kind === WikiTreeDropKind.After ? 1 : 0);
        }

        const isOwnPlace =
            (parentOf.get(idMoved) ?? null) === idParent &&
            (childrenOf.get(idParent) ?? []).indexOf(idMoved) === index;
        if (isOwnPlace) {
            return null;
        }
        if (isAppend) {
            return { idParent, idPrev: null, idNext: null };
        }
        const siblings = others(idParent);
        return {
            idParent,
            idPrev: siblings[index - 1] ?? null,
            idNext: siblings[index] ?? null
        };
    }

    public static ancestorIds(nodes: WikiTreeNode[], idPage: number): number[] {
        const byId = new Map(nodes.map(node => [node.idPage, node]));
        const ancestors: number[] = [];
        let idParent = byId.get(idPage)?.idParent ?? null;
        while (idParent !== null && !ancestors.includes(idParent)) {
            ancestors.push(idParent);
            idParent = byId.get(idParent)?.idParent ?? null;
        }
        return ancestors;
    }

    public static subtreeIds(nodes: WikiTreeNode[], idPage: number): number[] {
        const result = [idPage];
        for (let index = 0; index < result.length; index++) {
            for (const node of nodes) {
                if (node.idParent === result[index] && !result.includes(node.idPage)) {
                    result.push(node.idPage);
                }
            }
        }
        return result;
    }

    public static toParentOptions(
        nodes: WikiTreeNode[],
        idSpace: number,
        rootLabel: string,
        idsExcluded: number[] = []
    ): WikiParentOption[] {
        const excluded = new Set(idsExcluded);
        const options: WikiParentOption[] = [{ label: rootLabel, value: null, depth: 0 }];
        const walk = (entries: WikiTreeEntry[], depth: number): void => {
            for (const entry of entries) {
                if (excluded.has(entry.node.idPage)) {
                    continue;
                }
                options.push({ label: entry.node.title, value: entry.node.idPage, depth });
                walk(entry.children, depth + 1);
            }
        };
        walk(WikiTreeConverter.toEntries(nodes, idSpace), 0);
        return options;
    }

    public static toPickGroups(
        tree: WikiTree,
        query: string,
        idsLinked: number[]
    ): WikiPagePickGroup[] {
        const linked = new Set(idsLinked);
        const words = WikiTreeConverter.toQueryWords(query);
        return [WikiSpaceKind.Instance, WikiSpaceKind.Project]
            .map(kind => {
                const space = tree.spaces.find(candidate => candidate.kind === kind);
                const options = space
                    ? WikiTreeConverter.toParentOptions(tree.nodes, space.idSpace, '').slice(1)
                    : [];
                const pages = options
                    .filter(option => {
                        const title = WikiSlugConverter.toSlug(option.label);
                        return words.every(word => title.includes(word));
                    })
                    .map(option => ({
                        idPage: option.value ?? 0,
                        title: option.label,
                        depth: words.length > 0 ? 0 : option.depth,
                        isLinked: linked.has(option.value ?? 0)
                    }));
                return { kind, pages };
            })
            .filter(group => group.pages.length > 0);
    }

    public static toLinkCandidates(
        tree: WikiTree,
        query: string,
        limit: number
    ): WikiLinkCandidate[] {
        const words = WikiTreeConverter.toQueryWords(query);
        const kindOf = new Map(tree.spaces.map(space => [space.idSpace, space.kind]));
        return [WikiSpaceKind.Project, WikiSpaceKind.Instance]
            .flatMap(kind =>
                tree.nodes
                    .filter(node => kindOf.get(node.idSpace) === kind)
                    .filter(node => WikiTreeConverter.isTitleMatch(node.title, words))
                    .sort((left, right) => left.title.localeCompare(right.title))
                    .map(node => ({
                        idPage: node.idPage,
                        title: node.title,
                        slug: node.slug,
                        kind
                    }))
            )
            .slice(0, limit);
    }

    private static findEntry(entries: WikiTreeEntry[], idPage: number): WikiTreeEntry | null {
        for (const entry of entries) {
            if (entry.node.idPage === idPage) {
                return entry;
            }
            const found = WikiTreeConverter.findEntry(entry.children, idPage);
            if (found) {
                return found;
            }
        }
        return null;
    }

    private static toQueryWords(query: string): string[] {
        return WikiSlugConverter.toSlug(query).split('-').filter(Boolean);
    }

    private static isTitleMatch(title: string, words: string[]): boolean {
        const slug = WikiSlugConverter.toSlug(title);
        return words.every(word => slug.includes(word));
    }
}
