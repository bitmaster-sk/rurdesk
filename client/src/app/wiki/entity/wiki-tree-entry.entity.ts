import { WikiTreeDropKind } from '../constants/wiki-tree-drop-kind.enum';
import { WikiTreeNode } from '../model/wiki-tree.model';

export interface WikiTreeEntry {
    node: WikiTreeNode;
    children: WikiTreeEntry[];
    descendants: number;
}

export interface WikiTreeGroups {
    always: WikiTreeNode[];
    shared: WikiTreeEntry[];
    project: WikiTreeEntry[];
}

/** A visible row of the tree, flattened with its depth. */
export interface WikiTreeRow {
    entry: WikiTreeEntry;
    depth: number;
    isOpen: boolean;
}

/** Where a dragged page would land; `idPage` is null for the end of the top level. */
export interface WikiTreeDrop {
    idPage: number | null;
    kind: WikiTreeDropKind;
}
