/**
 * Pure three-way MockupDocument diff. Its edit contract references document
 * nodes only — no CST spans or text offsets — so it can be reused and tested
 * independently of Blueprint source patching.
 */
import type { AdwNode, MockupDocument } from '../types/mockup';

// ---------------------------------------------------------------------------
// Document diff (imported original vs edited)
// ---------------------------------------------------------------------------

const IGNORED_KEYS = new Set(['id', 'type', 'children', 'slot', 'sourceClass']);
const STYLE_KEYS = new Set(['suggested', 'destructive', 'flat', 'circular', 'styleClasses']);
const UNSUPPORTED_KEYS = new Set(['bindings', 'options', 'pages', 'imageId', 'breakpointCondition', 'breakpointSetters']);

const jsonEqual = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export type WritebackEdit =
  | { kind: 'set'; target: AdwNode; editedNode: AdwNode; key: string; value: unknown }
  | { kind: 'unset'; target: AdwNode; editedNode: AdwNode; key: string }
  | { kind: 'styles'; target: AdwNode; editedNode: AdwNode }
  | { kind: 'insert'; parent: AdwNode; editedParent: AdwNode; node: AdwNode; followingIds: string[] }
  | { kind: 'remove'; parent: AdwNode; child: AdwNode };

export interface DocumentDiff {
  edits: WritebackEdit[];
  unsupported: string[];
}

export function diffDocuments(original: MockupDocument, edited: MockupDocument): DocumentDiff {
  const edits: WritebackEdit[] = [];
  const unsupported: string[] = [];

  const diffNodes = (originalNode: AdwNode, editedNode: AdwNode) => {
    if (originalNode.type !== editedNode.type ||
        (originalNode.sourceClass ?? null) !== (editedNode.sourceClass ?? null)) {
      unsupported.push(`widget "${originalNode.id}": class/type changes are never written back — a source class is never replaced with a Protota-invented one.`);
      return;
    }
    const keys = new Set([...Object.keys(originalNode), ...Object.keys(editedNode)]);
    let stylesChanged = false;
    for (const key of keys) {
      if (IGNORED_KEYS.has(key)) continue;
      const before = originalNode[key];
      const after = editedNode[key];
      if (jsonEqual(before, after)) continue;
      if (STYLE_KEYS.has(key)) { stylesChanged = true; continue; }
      if (UNSUPPORTED_KEYS.has(key)) {
        unsupported.push(`widget "${originalNode.id}": edits to "${key}" are opaque source facts the patcher cannot write back yet.`);
        continue;
      }
      if (after === undefined || after === '' || after === false) {
        edits.push({ kind: 'unset', target: originalNode, editedNode, key });
      } else {
        edits.push({ kind: 'set', target: originalNode, editedNode, key, value: after });
      }
    }
    if (stylesChanged) edits.push({ kind: 'styles', target: originalNode, editedNode });

    const originalChildren = originalNode.children ?? [];
    const editedChildren = editedNode.children ?? [];
    const originalById = new Map(originalChildren.filter((child) => child.id).map((child) => [child.id, child]));
    const editedById = new Map(editedChildren.filter((child) => child.id).map((child) => [child.id, child]));
    const pairedOriginalOrder = originalChildren.filter((child) => editedById.has(child.id)).map((child) => child.id);
    const pairedEditedOrder = editedChildren.filter((child) => originalById.has(child.id)).map((child) => child.id);
    if (pairedOriginalOrder.join('\u0000') !== pairedEditedOrder.join('\u0000')) {
      unsupported.push(`widget "${originalNode.id}": reordering children is not written back yet (remove + re-add instead).`);
    }
    for (const child of originalChildren) {
      if (!editedById.has(child.id)) edits.push({ kind: 'remove', parent: originalNode, child });
    }
    editedChildren.forEach((child, index) => {
      if (originalById.has(child.id)) {
        diffNodes(originalById.get(child.id)!, child);
        return;
      }
      const followingIds = editedChildren.slice(index + 1).map((sibling) => sibling.id).filter((id) => originalById.has(id));
      edits.push({ kind: 'insert', parent: originalNode, editedParent: editedNode, node: child, followingIds });
    });
  };

  original.screens.forEach((screen, index) => {
    const counterpart = edited.screens.find((candidate) => candidate.id === screen.id) ?? edited.screens[index];
    if (!counterpart) {
      unsupported.push(`screen "${screen.id}" was removed — removing top-level screens is not written back.`);
      return;
    }
    diffNodes(screen.rootNode, counterpart.rootNode);
  });
  if (edited.screens.length > original.screens.length) {
    unsupported.push('the edited document has screens the source bundle does not; new top-level files are not created by write-back.');
  }
  return { edits, unsupported };
}
