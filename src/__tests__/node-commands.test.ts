import { describe, expect, it } from 'vitest';
import type { AdwNode, MockupDocument } from '../types/mockup';
import {
  addChildNode, deleteNode, deleteNodes, moveNode, moveNodeDown, moveNodeUp,
  updateNodeProps, updateNodesProps,
} from '../store/nodeCommands';

const n = (id: string, children?: AdwNode[]): AdwNode =>
  ({ id, type: 'box', ...(children ? { children } : {}) }) as AdwNode;

const mk = (): MockupDocument => ({
  id: 'd', title: 'D', colorScheme: 'auto', edges: [],
  screens: [
    { id: 's1', title: 'A', type: 'empty', width: 1, height: 1,
      rootNode: n('root', [n('a'), n('b'), n('dup')]) },
    { id: 's2', title: 'B', type: 'empty', width: 1, height: 1,
      rootNode: n('root2', [n('dup')]) },
  ],
});
const ids = (d: MockupDocument, s = 0) => d.screens[s].rootNode.children?.map((c) => c.id);

describe('node commands', () => {
  it('updateNodeProps / updateNodesProps report no change for unknown ids', () => {
    const doc = mk();
    expect(updateNodeProps(doc, 'nope', { title: 'x' })).toEqual({ doc, changed: false });
    expect(updateNodesProps(doc, [{ nodeId: 'nope', props: {} }]).changed).toBe(false);
    const r = updateNodeProps(doc, 'a', { title: 'x' });
    expect(r.changed).toBe(true);
    expect(r.doc.screens[0].rootNode.children?.[0].title).toBe('x');
    expect(doc.screens[0].rootNode.children?.[0].title).toBeUndefined();
  });

  it('addChildNode returns the created id, clamps index, refuses unknown parent', () => {
    const doc = mk();
    const r = addChildNode(doc, 'root', 'label' as AdwNode['type'], { id: 'new', index: 99, slot: 'top' });
    expect(r.createdId).toBe('new');
    expect(ids(r.doc)).toEqual(['a', 'b', 'dup', 'new']);
    const miss = addChildNode(doc, 'nope', 'label' as AdwNode['type'], { id: 'x' });
    expect(miss).toEqual({ doc, changed: false, createdId: null });
  });

  it('moveNodeUp/Down swap siblings and no-op at the edges', () => {
    const doc = mk();
    expect(moveNodeUp(doc, 'a').changed).toBe(false);
    expect(moveNodeDown(doc, 'dup').changed).toBe(false);
    expect(ids(moveNodeDown(doc, 'a').doc)).toEqual(['b', 'a', 'dup']);
    expect(ids(moveNodeUp(doc, 'b').doc)).toEqual(['b', 'a', 'dup']);
  });

  it('moveNode reparents keeping identity; illegal and same-position moves are no-ops', () => {
    const doc = mk();
    const r = moveNode(doc, 'a', 'b', 0, 'content');
    expect(r.changed).toBe(true);
    const b = r.doc.screens[0].rootNode.children?.find((c) => c.id === 'b');
    expect(b?.children?.[0].id).toBe('a');
    expect(b?.children?.[0].slot).toBe('content');
    expect(moveNode(doc, 'root', 'b', 0).changed).toBe(false);
    expect(moveNode(doc, 'a', 'a', 0).changed).toBe(false);
    expect(moveNode(doc, 'a', 'nope', 0).changed).toBe(false);
    expect(moveNode(doc, 'a', 'root', 0).changed).toBe(false);
    expect(moveNode(doc, 'a', 'root', 1).changed).toBe(false);
    expect(moveNode(mk(), 'root', 'root2', 0).changed).toBe(false);
  });

  it('moveNode refuses to move a node into its own descendant', () => {
    const doc = mk();
    const nested = moveNode(doc, 'a', 'b', 0).doc;
    expect(moveNode(nested, 'b', 'a', 0).changed).toBe(false);
  });

  it('deleteNode is screen-scoped when given a screen; roots are anchors', () => {
    const doc = mk();
    const scoped = deleteNode(doc, 'dup', 's2');
    expect(scoped.deletedIds).toEqual(['dup']);
    expect(ids(scoped.doc, 0)).toEqual(['a', 'b', 'dup']);
    expect(ids(scoped.doc, 1)).toEqual([]);
    expect(ids(deleteNode(doc, 'dup').doc, 0)).toEqual(['a', 'b']);
    expect(deleteNode(doc, 'root').changed).toBe(false);
    expect(deleteNode(doc, 'nope').changed).toBe(false);
  });

  it('deleteNodes batches, tolerates nodes gone with an ancestor', () => {
    const doc = moveNode(mk(), 'a', 'b', 0).doc;
    const r = deleteNodes(doc, ['b', 'a', 'root']);
    expect(r.deletedIds).toEqual(['b']);
    expect(ids(r.doc)).toEqual(['dup']);
    expect(deleteNodes(doc, ['root', 'nope']).changed).toBe(false);
  });
});
