import { produce } from 'immer';
import type { AdwNode, AdwNodeType, MockupDocument } from '../types/mockup';
import { findNodeById, findNodeLocation } from '../utils/treeHelpers';

/**
 * Pure node-tree commands over a MockupDocument. They know nothing about
 * Zustand, history, persistence, diagnostics or selection: the store commits
 * a result only when `changed` is true, so a no-op never creates a phantom
 * history entry.
 */
export interface NodeCommandResult {
  doc: MockupDocument;
  changed: boolean;
}

const unchanged = (doc: MockupDocument): NodeCommandResult => ({ doc, changed: false });

/** Merge props into every node answering to `nodeId` (all screens). */
export function updateNodeProps(
  doc: MockupDocument,
  nodeId: string,
  props: Partial<AdwNode>,
): NodeCommandResult {
  let changed = false;
  const update = (node: AdwNode): boolean => {
    if (node.id === nodeId) { Object.assign(node, props); return true; }
    return node.children?.some(update) ?? false;
  };
  const next = produce(doc, (draft) => {
    draft.screens.forEach((s) => { if (update(s.rootNode)) changed = true; });
  });
  return changed ? { doc: next, changed } : unchanged(doc);
}

/** Apply several edits; each edit lands on the first screen holding its id. */
export function updateNodesProps(
  doc: MockupDocument,
  edits: ReadonlyArray<{ nodeId: string; props: Partial<AdwNode> }>,
): NodeCommandResult {
  let changed = false;
  const next = produce(doc, (draft) => {
    for (const edit of edits) {
      const update = (node: AdwNode): boolean => {
        if (node.id === edit.nodeId) { Object.assign(node, edit.props); return true; }
        return node.children?.some(update) ?? false;
      };
      if (draft.screens.some((s) => update(s.rootNode))) changed = true;
    }
  });
  return changed ? { doc: next, changed } : unchanged(doc);
}

export interface AddChildOptions {
  /** Id for the new node; supplied by the caller so the command stays pure. */
  id: string;
  slot?: string;
  index?: number;
}

export interface AddChildResult extends NodeCommandResult {
  createdId: string | null;
}

/** Add a child of `type` to `parentId`, clamping `index` into range. */
export function addChildNode(
  doc: MockupDocument,
  parentId: string,
  type: AdwNodeType,
  { id, slot, index }: AddChildOptions,
): AddChildResult {
  const label = type.replace(/-/g, ' ');
  const newNode: AdwNode = {
    id,
    type,
    title: label.charAt(0).toUpperCase() + label.slice(1),
    // A named slot decides where a container puts the child, so it is part
    // of creating it rather than an edit afterwards.
    ...(slot ? { slot } : {}),
  };
  let placed = false;
  const next = produce(doc, (draft) => {
    const addTo = (node: AdwNode): boolean => {
      if (node.id === parentId) {
        node.children = node.children || [];
        const at = index === undefined
          ? node.children.length
          : Math.max(0, Math.min(index, node.children.length));
        node.children.splice(at, 0, newNode);
        placed = true;
        return true;
      }
      return node.children?.some(addTo) ?? false;
    };
    draft.screens.forEach((s) => addTo(s.rootNode));
  });
  return placed
    ? { doc: next, changed: true, createdId: id }
    : { doc, changed: false, createdId: null };
}

function swapWithSibling(doc: MockupDocument, nodeId: string, delta: -1 | 1): NodeCommandResult {
  let changed = false;
  const next = produce(doc, (draft) => {
    for (const screen of draft.screens) {
      const loc = findNodeLocation(screen.rootNode, nodeId);
      if (!loc) continue;
      const { parentChildren, index } = loc;
      const other = index + delta;
      if (other < 0 || other >= parentChildren.length) continue;
      const tmp = parentChildren[other];
      parentChildren[other] = parentChildren[index];
      parentChildren[index] = tmp;
      changed = true;
      break;
    }
  });
  return changed ? { doc: next, changed } : unchanged(doc);
}

export const moveNodeUp = (doc: MockupDocument, nodeId: string): NodeCommandResult =>
  swapWithSibling(doc, nodeId, -1);

export const moveNodeDown = (doc: MockupDocument, nodeId: string): NodeCommandResult =>
  swapWithSibling(doc, nodeId, 1);

/**
 * Reparent or reorder a node, preserving its identity. Screen roots, unknown
 * ids, moves into itself or a descendant, and same-position moves are no-ops.
 */
export function moveNode(
  doc: MockupDocument,
  nodeId: string,
  targetParentId: string,
  index: number,
  slot?: string,
): NodeCommandResult {
  if (nodeId === targetParentId) return unchanged(doc);
  // Screen roots are anchors, not movable layers.
  if (doc.screens.some((screen) => screen.rootNode.id === nodeId)) return unchanged(doc);
  let subject: AdwNode | null = null;
  let sourceLoc: ReturnType<typeof findNodeLocation> = null;
  for (const screen of doc.screens) {
    sourceLoc = findNodeLocation(screen.rootNode, nodeId);
    if (sourceLoc) { subject = sourceLoc.parentChildren[sourceLoc.index]; break; }
  }
  if (!subject || !sourceLoc) return unchanged(doc);
  // A node cannot move into itself or its own descendant.
  if (findNodeById([subject], targetParentId)) return unchanged(doc);
  let target: AdwNode | null = null;
  for (const screen of doc.screens) {
    target = findNodeById([screen.rootNode], targetParentId);
    if (target) break;
  }
  if (!target) return unchanged(doc);
  // Reordering to the position it already occupies is not an edit.
  if (target.children === sourceLoc.parentChildren && slot === undefined) {
    let finalIndex = Math.max(0, Math.min(index, target.children.length));
    if (finalIndex > sourceLoc.index) finalIndex -= 1;
    if (finalIndex === sourceLoc.index) return unchanged(doc);
  }

  const next = produce(doc, (draft) => {
    let loc: ReturnType<typeof findNodeLocation> = null;
    for (const screen of draft.screens) {
      loc = findNodeLocation(screen.rootNode, nodeId);
      if (loc) break;
    }
    let draftTarget: AdwNode | null = null;
    for (const screen of draft.screens) {
      draftTarget = findNodeById([screen.rootNode], targetParentId);
      if (draftTarget) break;
    }
    if (!loc || !draftTarget) return;
    // Splice the same node object out and back in — never delete+add —
    // so the node keeps its identity across the move.
    const [moved] = loc.parentChildren.splice(loc.index, 1);
    draftTarget.children = draftTarget.children ?? [];
    let insertAt = Math.max(0, Math.min(index, draftTarget.children.length + 1));
    if (loc.parentChildren === draftTarget.children && insertAt > loc.index) insertAt -= 1;
    insertAt = Math.min(insertAt, draftTarget.children.length);
    draftTarget.children.splice(insertAt, 0, moved);
    if (slot !== undefined) moved.slot = slot || undefined;
  });
  return { doc: next, changed: true };
}

export interface DeleteResult extends NodeCommandResult {
  /** Ids whose removal was requested and found (their subtrees go with them). */
  deletedIds: string[];
}

function deleteIds(
  doc: MockupDocument,
  nodeIds: readonly string[],
  scopedScreenId: string | null,
): DeleteResult {
  const deletedIds: string[] = [];
  const next = produce(doc, (draft) => {
    const screens = scopedScreenId
      ? draft.screens.filter((screen) => screen.id === scopedScreenId)
      : draft.screens;
    for (const nodeId of nodeIds) {
      for (const screen of screens) {
        // Screen roots are anchors: deleting one is a no-op, never a
        // fallthrough that removes a same-id node from another screen.
        if (screen.rootNode.id === nodeId) continue;
        const loc = findNodeLocation(screen.rootNode, nodeId);
        // A node already gone (deleted with a selected ancestor) is fine.
        if (loc) { loc.parentChildren.splice(loc.index, 1); deletedIds.push(nodeId); break; }
      }
    }
  });
  return deletedIds.length
    ? { doc: next, changed: true, deletedIds }
    : { doc, changed: false, deletedIds };
}

/**
 * Delete one node. Imported presets reuse ids across screens (#137), so a
 * caller that knows the owning screen passes `screenId` to scope the search;
 * without it the first match in document order is removed.
 */
export function deleteNode(
  doc: MockupDocument,
  nodeId: string,
  screenId: string | null = null,
): DeleteResult {
  return deleteIds(doc, [nodeId], screenId);
}

/** Delete a batch of nodes as one change. */
export function deleteNodes(doc: MockupDocument, nodeIds: readonly string[]): DeleteResult {
  return deleteIds(doc, nodeIds, null);
}
