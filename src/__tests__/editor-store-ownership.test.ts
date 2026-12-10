import { beforeEach, describe, expect, it } from 'vitest';
import type { AdwNode, MockupDocument } from '../types/mockup';

/**
 * The EditorStore is the only owner of selection and canvas chrome (#360).
 * mockupStore holds the document; its operations that invalidate a selection
 * update the editor store, and do so before the new document is visible, so
 * no subscriber ever sees a selected id whose node is already gone.
 *
 * The store persists snapshots to localStorage at module scope, so a stub
 * must exist before the store module is evaluated — hence the dynamic import.
 */
const backing = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => backing.get(key) ?? null,
  setItem: (key: string, value: string) => { backing.set(key, value); },
  removeItem: (key: string) => { backing.delete(key); },
  clear: () => { backing.clear(); },
  key: (index: number) => [...backing.keys()][index] ?? null,
  get length() { return backing.size; },
} as Storage;

const { useMockupStore } = await import('../store/mockupStore');
const { useEditorStore } = await import('../store/editorStore');
const { useDiagnosticsStore } = await import('../store/diagnosticsStore');

const EDITOR_FIELDS = [
  'selectedNodeId', 'selectedNodeIds', 'selectedScreenId', 'screenSelected',
  'screenDeleteNotice', 'showAddScreenModal', 'showFlows',
  'selectNode', 'toggleNodeSelection', 'selectNodes', 'selectScreen',
  'clearScreenDeleteNotice', 'setShowAddScreenModal', 'toggleShowFlows',
];

function makeDoc(): MockupDocument {
  const root: AdwNode = {
    id: 'root',
    type: 'window',
    children: [
      { id: 'a', type: 'button', title: 'A' },
      { id: 'b', type: 'button', title: 'B' },
    ],
  };
  return {
    id: 'doc-test',
    title: 'Test',
    edges: [],
    colorScheme: 'auto',
    screens: [
      { id: 's1', title: 'One', type: 'empty', width: 800, height: 600, rootNode: root },
      { id: 's2', title: 'Two', type: 'empty', width: 800, height: 600, rootNode: { id: 'root2', type: 'window' } },
    ],
  };
}

function nodeIds(doc: MockupDocument): Set<string> {
  const ids = new Set<string>();
  const visit = (node: AdwNode) => { ids.add(node.id); (node.children ?? []).forEach(visit); };
  doc.screens.forEach((screen) => visit(screen.rootNode));
  return ids;
}

beforeEach(() => {
  const doc = makeDoc();
  useMockupStore.setState({ doc, history: [doc], historyIndex: 0 });
  useDiagnosticsStore.setState({ diagnosticsEnabled: false, diagnostics: [] });
  useEditorStore.setState({ selectedNodeId: null, selectedNodeIds: [], selectedScreenId: 's1', showFlows: false });
});

describe('EditorStore owns selection (#360)', () => {
  it('mockupStore no longer carries a second copy of the editor state', () => {
    const state = useMockupStore.getState() as unknown as Record<string, unknown>;
    for (const field of EDITOR_FIELDS) expect(state).not.toHaveProperty(field);
  });

  it('a delete never publishes a document while the selection still names a removed node', () => {
    useEditorStore.getState().selectNodes(['a', 'b'], 's1');
    const dangling: string[][] = [];
    const unsubscribe = useMockupStore.subscribe((state, prev) => {
      if (state.doc === prev.doc) return;
      const present = nodeIds(state.doc);
      const stale = useEditorStore.getState().selectedNodeIds.filter((id) => !present.has(id));
      if (stale.length) dangling.push(stale);
    });
    try {
      useMockupStore.getState().deleteNode('b');
      useMockupStore.getState().cutNodes(['a']);
    } finally {
      unsubscribe();
    }
    expect(dangling).toEqual([]);
    expect(useEditorStore.getState().selectedNodeIds).toEqual([]);
  });

  it('evaluateCandidate puts the editor selection back after a mutation cleared it', () => {
    useEditorStore.getState().selectNodes(['a', 'b'], 's1');
    const candidate = useMockupStore.getState().evaluateCandidate(() => {
      useMockupStore.getState().deleteSelectedNodes();
      useMockupStore.getState().addEdge('s1', 's2');
    });
    expect(nodeIds(candidate).has('a')).toBe(false);
    expect(candidate.edges).toHaveLength(1);
    expect(useEditorStore.getState().selectedNodeIds).toEqual(['a', 'b']);
    expect(useEditorStore.getState().selectedNodeId).toBe('b');
    expect(useEditorStore.getState().showFlows).toBe(false);
  });
});
