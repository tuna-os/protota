import { describe, expect, it } from 'vitest';
import type { AdwNode, MockupDocument } from '../types/mockup';
import * as cmd from '../store/documentCommands';
import { MAX_HISTORY, pushHistory, redoHistory, undoHistory } from '../store/history';

// Pure commands: no localStorage stub or Zustand store needed (#468).
const node = (id: string, children?: AdwNode[]): AdwNode =>
  ({ id, type: 'box', title: id, ...(children ? { children } : {}) }) as AdwNode;

const makeDoc = (): MockupDocument => ({
  colorScheme: 'light',
  edges: [{ id: 'e1', sourceId: 's1', targetId: 's2' }],
  screens: [
    { id: 's1', title: 'One', type: 'window', width: 100, height: 100,
      rootNode: node('r1', [node('a'), node('b'), node('c')]) },
    { id: 's2', title: 'Two', type: 'window', width: 100, height: 100, rootNode: node('r2') },
  ],
}) as unknown as MockupDocument;

describe('document commands', () => {
  it('never mutates the input document', () => {
    const doc = makeDoc();
    const snapshot = JSON.stringify(doc);
    cmd.removeScreen(doc, 's1');
    cmd.connectScreens(doc, { id: 'e2', sourceId: 's2', targetId: 's1' });
    cmd.copyForest(doc, ['a']);
    expect(JSON.stringify(doc)).toBe(snapshot);
  });

  it('removeScreen drops the screen and its edges, null when unknown', () => {
    const next = cmd.removeScreen(makeDoc(), 's2')!;
    expect(next.screens.map((s) => s.id)).toEqual(['s1']);
    expect(next.edges).toEqual([]);
    expect(cmd.removeScreen(makeDoc(), 'nope')).toBeNull();
  });

  it('patchScreen and appendScreen are pure', () => {
    const doc = makeDoc();
    const patched = cmd.patchScreen(doc, 's1', { title: 'Renamed' });
    expect(patched.screens[0].title).toBe('Renamed');
    expect(doc.screens[0].title).toBe('One');
    const appended = cmd.appendScreen(doc, {
      id: 's3', title: 'Three', type: 'empty', width: 10, height: 10,
      rootNode: node('r3'),
    });
    expect(appended.screens.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
  });

  it('connectScreens rejects self-loops and duplicates', () => {
    const edge = { id: 'e2', sourceId: 's1', targetId: 's2' };
    expect(cmd.connectScreens(makeDoc(), edge)).toBeNull();
    expect(cmd.connectScreens(makeDoc(), { ...edge, targetId: 's1' })).toBeNull();
    expect(cmd.connectScreens(makeDoc(), { ...edge, sourceId: 's2', targetId: 's1' })!.edges)
      .toHaveLength(2);
  });

  it('disconnectEdge and clearScreens return new documents', () => {
    const doc = makeDoc();
    expect(cmd.disconnectEdge(doc, 'e1').edges).toEqual([]);
    const cleared = cmd.clearScreens(doc);
    expect(cleared.screens).toEqual([]);
    expect(cleared.edges).toEqual([]);
  });

  it('copyForest / duplicateForest / pasteForest report landed ids and preserve the input', () => {
    const doc = makeDoc();
    const forest = cmd.copyForest(doc, ['a']);
    expect(forest.map((tree) => tree.id)).toEqual(['a']);
    expect(cmd.duplicateForest(doc, ['zzz'])).toEqual({ doc, createdIds: [] });
    const pasted = cmd.pasteForest(doc, 'r1', forest);
    expect(pasted.pastedIds).toHaveLength(1);
    expect(pasted.pastedIds[0]).not.toBe('a');
    expect(pasted.doc.screens[0].rootNode.children).toHaveLength(4);
    expect(cmd.pasteForest(doc, 'r1', []).doc).toBe(doc);
  });

  it('withColorScheme is null when unchanged', () => {
    expect(cmd.withColorScheme(makeDoc(), 'light')).toBeNull();
    expect(cmd.withColorScheme(makeDoc(), 'dark')!.colorScheme).toBe('dark');
  });
});

describe('history transitions', () => {
  const d = (n: number) => ({ ...makeDoc(), colorScheme: String(n) }) as unknown as MockupDocument;

  it('push drops the redo tail', () => {
    const h = { history: [d(0), d(1), d(2)], historyIndex: 0 };
    const next = pushHistory(h, d(9));
    expect(next.history).toHaveLength(2);
    expect(next.historyIndex).toBe(1);
  });

  it('push caps at MAX_HISTORY, dropping the oldest', () => {
    let h = { history: [d(0)], historyIndex: 0 };
    for (let i = 1; i <= MAX_HISTORY + 5; i++) h = pushHistory(h, d(i));
    expect(h.history).toHaveLength(MAX_HISTORY);
    expect(h.historyIndex).toBe(MAX_HISTORY - 1);
    expect(h.history[0].colorScheme).toBe('6');
  });

  it('undo/redo stop at the ends', () => {
    const h = { history: [d(0), d(1)], historyIndex: 1 };
    expect(redoHistory(h)).toBeNull();
    const back = undoHistory(h)!;
    expect(back.historyIndex).toBe(0);
    expect(back.doc.colorScheme).toBe('0');
    expect(undoHistory({ ...h, historyIndex: 0 })).toBeNull();
    expect(redoHistory({ ...h, historyIndex: 0 })!.doc.colorScheme).toBe('1');
  });
});