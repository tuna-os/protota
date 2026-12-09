import { describe, expect, it } from 'vitest';
import type { AdwNode, MockupDocument } from '../types/mockup';
import {
  copyForestCommand,
  cutForestCommand,
  duplicateForestCommand,
  pasteForestCommand,
} from '../store/clipboardCommands';

const node = (id: string, type: AdwNode['type'], children?: AdwNode[]): AdwNode =>
  ({ id, type, ...(children ? { children } : {}) }) as AdwNode;

function makeDoc(): MockupDocument {
  return {
    screens: [
      {
        id: 's1', title: 'S1', type: 'empty', width: 800, height: 600,
        rootNode: node('root', 'box', [
          node('a', 'box', [node('a1', 'button'), node('a2', 'label')]),
          node('b', 'box'),
          node('c', 'button'),
        ]),
      },
      {
        id: 's2', title: 'S2', type: 'empty', width: 800, height: 600,
        rootNode: node('s2root', 'box', [node('d', 'box')]),
      },
    ],
    edges: [],
  } as unknown as MockupDocument;
}

const childIds = (doc: MockupDocument, screen: number) =>
  (doc.screens[screen].rootNode.children ?? []).map((c) => c.id);

describe('clipboard commands', () => {
  it('copies in selection order, shallowest only, dropping unknown ids', () => {
    const doc = makeDoc();
    const { copiedIds, trees } = copyForestCommand(doc, ['c', 'a1', 'a', 'nope']);
    expect(copiedIds).toEqual(['c', 'a']);
    expect(trees[1].children).toHaveLength(2);
    expect(trees[1]).not.toBe(doc.screens[0].rootNode.children![0]);
    expect(copyForestCommand(doc, ['nope']).trees).toEqual([]);
  });

  it('cut removes copied roots but never a screen root', () => {
    const doc = makeDoc();
    const cut = cutForestCommand(doc, ['a', 'c']);
    expect(cut.deletedIds).toEqual(['a', 'c']);
    expect(childIds(cut.doc, 0)).toEqual(['b']);
    expect(childIds(doc, 0)).toEqual(['a', 'b', 'c']);

    const rootCut = cutForestCommand(doc, ['root']);
    expect(rootCut.copiedIds).toEqual(['root']);
    expect(rootCut.deletedIds).toEqual([]);
    expect(rootCut.doc).toBe(doc);
  });

  it('pastes across screens with fresh ids and reports skipped types', () => {
    const doc = makeDoc();
    const { trees } = copyForestCommand(doc, ['a', 'c']);
    const res = pasteForestCommand(doc, trees, 'd');
    expect(res.pastedIds).toHaveLength(2);
    expect(res.pastedIds).not.toContain('a');
    expect(res.doc.screens[1].rootNode.children![0].children!.map((c) => c.id))
      .toEqual(res.pastedIds);

    // A leaf under a box cannot hold a window and neither can its parent.
    const prefs = pasteForestCommand(doc, [node('p', 'window')], 'a1');
    expect(prefs.skipped).toEqual(['window']);
    expect(prefs.doc).toBe(doc);
  });

  it('empty clipboard or unknown target preserves document identity', () => {
    const doc = makeDoc();
    expect(pasteForestCommand(doc, [], 'b').doc).toBe(doc);
    const { trees } = copyForestCommand(doc, ['c']);
    const res = pasteForestCommand(doc, trees, 'missing');
    expect(res.doc).toBe(doc);
    expect(res.skipped).toEqual(['button']);
  });

  it('duplicates beside or into each original, no-op for unknown ids', () => {
    const doc = makeDoc();
    const res = duplicateForestCommand(doc, ['c', 'b']);
    expect(res.createdIds).toHaveLength(2);
    // c is a leaf: lands beside; b is a box: lands inside.
    expect(childIds(res.doc, 0)).toEqual(['a', 'b', 'c', res.createdIds[0]]);
    expect(res.doc.screens[0].rootNode.children![1].children![0].id).toBe(res.createdIds[1]);
    expect(duplicateForestCommand(doc, ['nope']).doc).toBe(doc);
  });
});
