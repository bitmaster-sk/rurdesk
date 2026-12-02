import { WikiAgentAccess } from '../constants/wiki-agent-access.enum';
import { WikiSpaceKind } from '../constants/wiki-space-kind.enum';
import { WikiTreeDropKind } from '../constants/wiki-tree-drop-kind.enum';
import { WikiTree, WikiTreeNode } from '../model/wiki-tree.model';
import { WikiTreeConverter } from './wiki-tree.converter';

const node = (
    idPage: number,
    idSpace: number,
    idParent: number | null,
    rank: string,
    agentAccess = WikiAgentAccess.OnDemand
): WikiTreeNode => ({
    idPage,
    idSpace,
    idParent,
    slug: `p${idPage}`,
    title: `Page ${idPage}`,
    agentAccess,
    rank
});

const tree: WikiTree = {
    spaces: [
        {
            idSpace: 1,
            kind: WikiSpaceKind.Instance,
            canEdit: true,
            canManage: false,
            idHomePage: null
        },
        {
            idSpace: 2,
            kind: WikiSpaceKind.Project,
            canEdit: true,
            canManage: true,
            idHomePage: null
        }
    ],
    nodes: [
        node(1, 2, null, 'n'),
        node(2, 2, null, 'm'),
        node(3, 2, 1, 'm', WikiAgentAccess.Always),
        node(4, 2, 3, 'm'),
        node(5, 1, null, 'm'),
        node(6, 2, 99, 'z')
    ],
    alwaysTokens: 0,
    tokenLimit: 12000,
    trashCount: 0,
    proposalCount: 0
};

describe('WikiTreeConverter', () => {
    it('splits nodes into always-read, shared and project trees ordered by rank', () => {
        const groups = WikiTreeConverter.toGroups(tree);
        expect(groups.always.map(entry => entry.idPage)).toEqual([3]);
        expect(groups.shared.map(entry => entry.node.idPage)).toEqual([5]);
        expect(groups.project.map(entry => entry.node.idPage)).toEqual([2, 1, 6]);
    });

    it('nests children and counts all descendants', () => {
        const page1 = WikiTreeConverter.toGroups(tree).project[1];
        expect(page1.children[0].node.idPage).toBe(3);
        expect(page1.children[0].children[0].node.idPage).toBe(4);
        expect(page1.descendants).toBe(2);
    });

    it('treats a node with an unknown parent as a root', () => {
        expect(WikiTreeConverter.toGroups(tree).project[2].node.idPage).toBe(6);
    });

    it('lists ancestors from the closest up and the whole subtree', () => {
        expect(WikiTreeConverter.ancestorIds(tree.nodes, 4)).toEqual([3, 1]);
        expect(WikiTreeConverter.subtreeIds(tree.nodes, 1)).toEqual([1, 3, 4]);
    });

    it('lists parent choices as plain titles with their depth and skips excluded pages', () => {
        const options = WikiTreeConverter.toParentOptions(tree.nodes, 2, 'Top', [4]);
        expect(options[0]).toEqual({ label: 'Top', value: null, depth: 0 });
        expect(options.every(option => !option.label.includes('—'))).toBe(true);
        expect(options.some(option => option.value === 4)).toBe(false);
        expect(options.find(option => option.value === 3)?.depth).toBe(1);
    });

    it('offers the pages of both spaces as an indented tree and marks linked ones', () => {
        const groups = WikiTreeConverter.toPickGroups(tree, '', [3]);
        expect(groups.map(group => group.kind)).toEqual([
            WikiSpaceKind.Instance,
            WikiSpaceKind.Project
        ]);
        const project = groups[1].pages;
        expect(project.map(page => [page.idPage, page.depth])).toEqual([
            [2, 0],
            [1, 0],
            [3, 1],
            [4, 2],
            [6, 0]
        ]);
        expect(project.find(page => page.idPage === 3)?.isLinked).toBe(true);
        expect(project.find(page => page.idPage === 4)?.isLinked).toBe(false);
    });

    it('filters picks by part of the title, ignoring case and diacritics', () => {
        const named: WikiTree = {
            ...tree,
            nodes: [
                { ...node(1, 2, null, 'm'), title: 'Prehľad systému' },
                { ...node(2, 2, 1, 'm'), title: 'Nasadenie' },
                { ...node(3, 1, null, 'm'), title: 'Security' }
            ]
        };
        const groups = WikiTreeConverter.toPickGroups(named, 'sys PREHL', []);
        expect(groups).toEqual([
            {
                kind: WikiSpaceKind.Project,
                pages: [{ idPage: 1, title: 'Prehľad systému', depth: 0, isLinked: false }]
            }
        ]);
        expect(WikiTreeConverter.toPickGroups(named, 'nothing', [])).toEqual([]);
    });

    it('suggests link targets by part of the title, project pages first, up to a limit', () => {
        const named: WikiTree = {
            ...tree,
            nodes: [
                { ...node(1, 1, null, 'm'), title: 'Deploy everywhere' },
                { ...node(2, 2, null, 'm'), title: 'Release' },
                { ...node(3, 2, 2, 'm'), title: 'Deploy here' }
            ]
        };
        expect(WikiTreeConverter.toLinkCandidates(named, 'depl', 8)).toEqual([
            { idPage: 3, title: 'Deploy here', slug: 'p3', kind: WikiSpaceKind.Project },
            { idPage: 1, title: 'Deploy everywhere', slug: 'p1', kind: WikiSpaceKind.Instance }
        ]);
        expect(WikiTreeConverter.toLinkCandidates(named, '', 2)).toHaveLength(2);
    });

    describe('dragging', () => {
        // A (10) > A1 (11) > A11 (12), A2 (13); B (20); C (30)
        const entries = WikiTreeConverter.toEntries(
            [
                node(10, 2, null, 'a'),
                node(11, 2, 10, 'a'),
                node(12, 2, 11, 'a'),
                node(13, 2, 10, 'b'),
                node(20, 2, null, 'b'),
                node(30, 2, null, 'c')
            ],
            2
        );
        const open = new Set([10, 11]);
        const move = (idMoved: number, idPage: number | null, kind: WikiTreeDropKind) =>
            WikiTreeConverter.toMove(entries, open, idMoved, { idPage, kind });

        it('flattens the visible rows with their depth and folds the dragged page', () => {
            const rows = (idFolded: number | null) =>
                WikiTreeConverter.toRows(entries, open, idFolded).map(
                    row => `${row.entry.node.idPage}:${row.depth}`
                );
            expect(rows(null)).toEqual(['10:0', '11:1', '12:2', '13:1', '20:0', '30:0']);
            expect(rows(11)).toEqual(['10:0', '11:1', '13:1', '20:0', '30:0']);
            expect(WikiTreeConverter.toRows(entries, new Set(), null)).toHaveLength(3);
        });

        it('splits a row into before, into and after', () => {
            expect(WikiTreeConverter.toDropKind(0.1)).toBe(WikiTreeDropKind.Before);
            expect(WikiTreeConverter.toDropKind(0.5)).toBe(WikiTreeDropKind.Into);
            expect(WikiTreeConverter.toDropKind(0.9)).toBe(WikiTreeDropKind.After);
        });

        it('refuses the page itself and its subpages', () => {
            for (const kind of Object.values(WikiTreeDropKind)) {
                expect(move(10, 10, kind)).toBeNull();
                expect(move(10, 12, kind)).toBeNull();
            }
            expect(
                WikiTreeConverter.isDropAllowed(entries, 10, {
                    idPage: 11,
                    kind: WikiTreeDropKind.Into
                })
            ).toBe(false);
            expect(
                WikiTreeConverter.isDropAllowed(entries, 11, {
                    idPage: 20,
                    kind: WikiTreeDropKind.Into
                })
            ).toBe(true);
        });

        it('puts a page into another at its end', () => {
            expect(move(30, 20, WikiTreeDropKind.Into)).toEqual({
                idParent: 20,
                idPrev: null,
                idNext: null
            });
            expect(move(20, 11, WikiTreeDropKind.Into)).toEqual({
                idParent: 11,
                idPrev: null,
                idNext: null
            });
        });

        it('places a page before or after a row among the neighbours without itself', () => {
            expect(move(30, 20, WikiTreeDropKind.Before)).toEqual({
                idParent: null,
                idPrev: 10,
                idNext: 20
            });
            expect(move(12, 13, WikiTreeDropKind.After)).toEqual({
                idParent: 10,
                idPrev: 13,
                idNext: null
            });
            expect(move(10, 30, WikiTreeDropKind.After)).toEqual({
                idParent: null,
                idPrev: 30,
                idNext: null
            });
        });

        it('makes the page the first child after an open folder', () => {
            expect(move(30, 10, WikiTreeDropKind.After)).toEqual({
                idParent: 10,
                idPrev: null,
                idNext: 11
            });
            expect(move(30, 13, WikiTreeDropKind.After)).toEqual({
                idParent: 10,
                idPrev: 13,
                idNext: null
            });
        });

        it('moves a subpage to the end of the top level', () => {
            expect(move(12, null, WikiTreeDropKind.End)).toEqual({
                idParent: null,
                idPrev: null,
                idNext: null
            });
        });

        it('emits nothing for a drop at the own place', () => {
            expect(move(20, 30, WikiTreeDropKind.Before)).toBeNull();
            expect(move(12, 11, WikiTreeDropKind.After)).toBeNull();
            expect(move(13, 10, WikiTreeDropKind.Into)).toBeNull();
            expect(move(30, null, WikiTreeDropKind.End)).toBeNull();
            expect(move(11, 10, WikiTreeDropKind.After)).toBeNull();
        });
    });
});
