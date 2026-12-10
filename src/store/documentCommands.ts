import { produce } from 'immer';
import type { AdwNode, MockupDocument, Screen, AdwNodeType } from '../types/mockup';
import { findNodeById } from '../utils/treeHelpers';
import { filterShallowest } from '../utils/selection';
import { placeTreeAt, withFreshIds } from './treeOps';

/**
 * Pure document commands (#468): each takes a `MockupDocument` and returns the
 * next one, with no Zustand, browser, or persistence dependency. Commands that
 * can be a no-op return `null` so the caller skips the undo snapshot; those
 * that always snapshot (as the store always did) return a document.
 *
 * Node-tree mutation lives in `nodeCommands.ts` (#475); this module covers the
 * remaining screen, flow-edge, and clipboard operations.
 */

type Edge = MockupDocument['edges'][number];

function findNode(screens: Screen[], nodeId: string): AdwNode | null {
  for (const screen of screens) {
    const found = findNodeById([screen.rootNode], nodeId);
    if (found) return found;
  }
  return null;
}

/** Remove a screen and the flow edges touching it. Null when unknown. */
export function removeScreen(doc: MockupDocument, screenId: string): MockupDocument | null {
  const index = doc.screens.findIndex((screen) => screen.id === screenId);
  if (index < 0) return null;
  return produce(doc, (draft) => {
    draft.screens.splice(index, 1);
    draft.edges = draft.edges.filter(
      (edge) => edge.sourceId !== screenId && edge.targetId !== screenId,
    );
  });
}

export function patchScreen(
  doc: MockupDocument,
  screenId: string,
  props: Partial<Pick<Screen, 'width' | 'height' | 'title'>>,
): MockupDocument {
  return produce(doc, (draft) => {
    const screen = draft.screens.find((s) => s.id === screenId);
    if (screen) Object.assign(screen, props);
  });
}

export function appendScreen(doc: MockupDocument, screen: Screen): MockupDocument {
  return produce(doc, (draft) => { draft.screens.push(screen); });
}

export function withColorScheme(
  doc: MockupDocument,
  scheme: MockupDocument['colorScheme'],
): MockupDocument | null {
  if (doc.colorScheme === scheme) return null;
  return produce(doc, (draft) => { draft.colorScheme = scheme; });
}

/** Null for self-loops and duplicate edges. */
export function connectScreens(doc: MockupDocument, edge: Edge): MockupDocument | null {
  if (edge.sourceId === edge.targetId) return null;
  if (doc.edges.some((e) => e.sourceId === edge.sourceId && e.targetId === edge.targetId)) return null;
  return produce(doc, (draft) => { draft.edges.push(edge); });
}

export function disconnectEdge(doc: MockupDocument, edgeId: string): MockupDocument {
  return produce(doc, (draft) => {
    draft.edges = draft.edges.filter((edge) => edge.id !== edgeId);
  });
}

export function clearScreens(doc: MockupDocument): MockupDocument {
  return { ...doc, edges: [], screens: [] };
}

/** Deep-copy the shallowest of `nodeIds`, in the given order; unknown ids dropped. */
export function copyForest(doc: MockupDocument, nodeIds: string[]): AdwNode[] {
  const trees: AdwNode[] = [];
  for (const id of filterShallowest(nodeIds, doc.screens)) {
    const found = findNode(doc.screens, id);
    if (found) trees.push(JSON.parse(JSON.stringify(found)));
  }
  return trees;
}

export interface PasteResult {
  doc: MockupDocument;
  pastedIds: string[];
  skipped: AdwNodeType[];
}

/** Paste a forest into/beside `targetId`. `doc` is returned unchanged when nothing lands. */
export function pasteForest(doc: MockupDocument, targetId: string, clipboard: AdwNode[]): PasteResult {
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

/** Duplicate each shallowest subtree beside/into its own original. */
export function duplicateForest(
  doc: MockupDocument,
  nodeIds: string[],
): { doc: MockupDocument; createdIds: string[] } {
  const copies: Array<{ sourceId: string; copy: AdwNode }> = [];
  for (const id of filterShallowest(nodeIds, doc.screens)) {
    const found = findNode(doc.screens, id);
    if (found) copies.push({ sourceId: id, copy: withFreshIds(JSON.parse(JSON.stringify(found))) });
  }
  const createdIds: string[] = [];
  const next = produce(doc, (draft) => {
    for (const { sourceId, copy } of copies) {
      if (placeTreeAt(draft.screens, sourceId, copy, 0)) createdIds.push(copy.id);
    }
  });
  return { doc: createdIds.length === 0 ? doc : next, createdIds };
}