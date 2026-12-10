import { produce } from 'immer';
import type { AdwNode, AdwNodeType, MockupDocument } from '../types/mockup';
import { findNodeById, findNodeLocation } from '../utils/treeHelpers';
import { filterShallowest } from '../utils/selection';
import { placeTreeAt, withFreshIds } from './treeOps';

/**
 * Pure forest clipboard commands (#476). Each takes a MockupDocument plus
 * explicit ids or clipboard data and returns the next document with operation
 * metadata. A failed or no-op command returns the SAME document reference, so
 * a composing store can skip the history snapshot. The clipboard itself,
 * selection, and commits belong to the composing store.
 */

const cloneNode = (node: AdwNode): AdwNode => JSON.parse(JSON.stringify(node));

/** Selection-ordered, shallowest-filtered subtrees; unknown ids are dropped. */
function resolveForest(doc: MockupDocument, nodeIds: readonly string[]): AdwNode[] {
  const trees: AdwNode[] = [];
  for (const id of filterShallowest(nodeIds, doc.screens)) {
    for (const screen of doc.screens) {
      const found = findNodeById([screen.rootNode], id);
      if (found) { trees.push(cloneNode(found)); break; }
    }
  }
  return trees;
}

export interface CopyForestResult {
  /** Detached copies in selection order; empty when nothing resolved. */
  trees: AdwNode[];
  copiedIds: string[];
}

export function copyForestCommand(doc: MockupDocument, nodeIds: readonly string[]): CopyForestResult {
  const trees = resolveForest(doc, nodeIds);
  return { trees, copiedIds: trees.map((tree) => tree.id) };
}

export interface CutForestResult extends CopyForestResult {
  doc: MockupDocument;
  deletedIds: string[];
}

/** Copy, then remove the copied roots. Screen roots are copied but never removed. */
export function cutForestCommand(doc: MockupDocument, nodeIds: readonly string[]): CutForestResult {
  const { trees, copiedIds } = copyForestCommand(doc, nodeIds);
  const deletedIds: string[] = [];
  if (copiedIds.length === 0) return { doc, trees, copiedIds, deletedIds };
  const next = produce(doc, (draft) => {
    for (const nodeId of copiedIds) {
      for (const screen of draft.screens) {
        if (screen.rootNode.id === nodeId) continue; // roots are anchors
        const loc = findNodeLocation(screen.rootNode, nodeId);
        if (loc) { loc.parentChildren.splice(loc.index, 1); deletedIds.push(nodeId); break; }
      }
    }
  });
  return { doc: deletedIds.length === 0 ? doc : next, trees, copiedIds, deletedIds };
}

export interface PasteForestResult {
  doc: MockupDocument;
  pastedIds: string[];
  skipped: AdwNodeType[];
}

/**
 * Paste `clipboard` sequentially into/beside `targetId` (any screen). Each
 * tree resolves legality individually; trees that fit nowhere are reported
 * in `skipped` and the rest still land. Pasted trees get fresh ids.
 */
export function pasteForestCommand(
  doc: MockupDocument,
  clipboard: readonly AdwNode[],
  targetId: string,
): PasteForestResult {
  const pastedIds: string[] = [];
  const skipped: AdwNodeType[] = [];
  if (clipboard.length === 0) return { doc, pastedIds, skipped };
  const copies = clipboard.map(withFreshIds);
  const next = produce(doc, (draft) => {
    let besideOffset = 0;
    for (const copy of copies) {
      const landed = placeTreeAt(draft.screens, targetId, copy, besideOffset);
      if (landed === null) { skipped.push(copy.type); continue; }
      if (landed === 'beside') besideOffset += 1;
      pastedIds.push(copy.id);
    }
  });
  return { doc: pastedIds.length === 0 ? doc : next, pastedIds, skipped };
}

export interface DuplicateForestResult {
  doc: MockupDocument;
  createdIds: string[];
}

/** Duplicate each shallowest subtree beside (or into) its own original. */
export function duplicateForestCommand(
  doc: MockupDocument,
  nodeIds: readonly string[],
): DuplicateForestResult {
  const copies = resolveForest(doc, nodeIds).map((tree) => ({
    sourceId: tree.id,
    copy: withFreshIds(tree),
  }));
  const createdIds: string[] = [];
  if (copies.length === 0) return { doc, createdIds };
  const next = produce(doc, (draft) => {
    for (const { sourceId, copy } of copies) {
      // Each duplicate lands relative to its OWN original, never batched.
      if (placeTreeAt(draft.screens, sourceId, copy, 0)) createdIds.push(copy.id);
    }
  });
  return { doc: createdIds.length === 0 ? doc : next, createdIds };
}
