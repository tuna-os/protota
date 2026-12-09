import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdwNode, MockupDocument } from '../types/mockup';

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
const { getBufferedEvents, clearBufferedEvents } = await import('../observability/logger');

function makeDoc(): MockupDocument {
  const root: AdwNode = {
    id: 'root',
    type: 'window',
    children: [{ id: 'a', type: 'button', title: 'A' }, { id: 'b', type: 'button', title: 'B' }],
  };
  return {
    screens: [{ id: 's1', title: 'S', type: 'standard', width: 400, height: 300, rootNode: root }],
    edges: [],
  } as unknown as MockupDocument;
}

const events = (name: string) => getBufferedEvents().filter((e) => e.name === name);

describe('mockupStore telemetry (#581)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const doc = makeDoc();
    useMockupStore.setState({ doc, history: [doc], historyIndex: 0 });
    useEditorStore.setState({ selectedNodeId: null, selectedNodeIds: [], selectedScreenId: 's1' });
    clearBufferedEvents();
  });

  it('emits one transaction.commit per committed transaction', () => {
    const s = useMockupStore.getState();
    s.runInTransaction(() => {
      s.updateNodeProps('a', { title: 'A2' });
      s.updateNodeProps('b', { title: 'B2' });
    });
    const ev = events('transaction.commit');
    expect(ev).toHaveLength(1);
    expect(Object.keys(ev[0].attributes).sort()).toEqual(['duration_ms', 'mutation_count']);
    expect(ev[0].attributes.mutation_count).toBe(2);
  });

  it('emits nothing for an empty transaction', () => {
    useMockupStore.getState().runInTransaction(() => {});
    expect(events('transaction.commit')).toHaveLength(0);
  });

  it('emits selection.change with node_count and depth', () => {
    useEditorStore.getState().selectNode('a', 's1');
    const ev = events('selection.change');
    expect(ev).toHaveLength(1);
    expect(Object.keys(ev[0].attributes).sort()).toEqual(['depth', 'node_count']);
    expect(ev[0].attributes).toMatchObject({ node_count: 1, depth: 1 });
  });

  it('emits history.navigate for undo and redo only when they move', () => {
    const s = useMockupStore.getState();
    s.undo();
    expect(events('history.navigate')).toHaveLength(0);
    s.updateNodeProps('a', { title: 'X' });
    s.undo();
    s.redo();
    const ev = events('history.navigate');
    expect(ev.map((e) => e.attributes)).toEqual([{ direction: 'undo' }, { direction: 'redo' }]);
  });
});
