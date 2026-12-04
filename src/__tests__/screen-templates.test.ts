import { describe, expect, it } from 'vitest';
import { LEGAL_CHILDREN, TEMPLATE_ROOT, type AdwNode, type ScreenTemplateType } from '../types/mockup';
import { createRootNode, initialDocument, isStarterDocument, uid } from '../store/templates';

/**
 * Every "Add screen" template must stay buildable in the editor: the template
 * a user starts from may not use a parent/child pair the palette refuses, and
 * it may not reuse a node id (selection, undo and write-back all key on ids).
 */
const TEMPLATE_TYPES = Object.keys(TEMPLATE_ROOT) as ScreenTemplateType[];

function walk(node: AdwNode, visit: (node: AdwNode, parent: AdwNode | null) => void, parent: AdwNode | null = null) {
  visit(node, parent);
  for (const child of node.children ?? []) walk(child, visit, node);
}

describe('createRootNode', () => {
  it('covers every screen template type', () => {
    expect(TEMPLATE_TYPES.length).toBe(9);
  });

  it.each(TEMPLATE_TYPES)('%s produces the root widget type the template table declares', (type) => {
    expect(createRootNode(type, 'My Screen').type).toBe(TEMPLATE_ROOT[type]);
  });

  it.each(TEMPLATE_TYPES)('%s uses only parent/child pairs the palette permits', (type) => {
    const illegal: string[] = [];
    walk(createRootNode(type, 'My Screen'), (node, parent) => {
      if (parent && !LEGAL_CHILDREN[parent.type].includes(node.type)) {
        illegal.push(`${parent.type} > ${node.type}`);
      }
    });
    expect(illegal).toEqual([]);
  });

  it.each(TEMPLATE_TYPES)('%s gives every node a distinct id', (type) => {
    const ids: string[] = [];
    walk(createRootNode(type, 'My Screen'), (node) => ids.push(node.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives two screens built from the same template disjoint ids', () => {
    const first: string[] = [];
    const second: string[] = [];
    walk(createRootNode('standard', 'A'), (node) => first.push(node.id));
    walk(createRootNode('standard', 'B'), (node) => second.push(node.id));
    expect(first.filter((id) => second.includes(id))).toEqual([]);
  });

  it('carries the screen title into the window title and header bar', () => {
    const root = createRootNode('standard', 'Library');
    const titles: Array<string | undefined> = [];
    walk(root, (node) => {
      if (node.type === 'header-bar' || node.type === 'window-title') titles.push(node.title);
    });
    expect(titles).toEqual(['Library', 'Library']);
  });

  it.each(['preferences', 'dialog', 'about'] as const)('%s uses the screen title as its own title', (type) => {
    expect(createRootNode(type, 'Library').title).toBe('Library');
  });

  it('keeps the confirm button of an alert dialog destructive and the OK of a dialog suggested', () => {
    const alert = createRootNode('alert-dialog', 'ignored');
    expect(alert.children?.find((c) => c.title === 'Delete')?.destructive).toBe(true);

    const dialog = createRootNode('dialog', 'Ask');
    let ok: AdwNode | undefined;
    walk(dialog, (node) => {
      if (node.title === 'OK') ok = node;
    });
    expect(ok?.suggested).toBe(true);
  });

  it('gives the view-switcher template two pages in its view stack', () => {
    let pages = 0;
    walk(createRootNode('view-switcher', 'Views'), (node) => {
      if (node.type === 'view-stack') pages = node.children?.length ?? 0;
    });
    expect(pages).toBe(2);
  });
});

describe('uid', () => {
  it('prefixes the id with its kind', () => {
    expect(uid('node')).toMatch(/^node-\d+-[a-z0-9]+$/);
  });
});

describe('isStarterDocument', () => {
  it('is true only for the pristine starter document reference', () => {
    expect(isStarterDocument(initialDocument)).toBe(true);
    expect(isStarterDocument({ ...initialDocument })).toBe(false);
    expect(isStarterDocument(structuredClone(initialDocument))).toBe(false);
  });

  it('builds the starter from a legal window tree', () => {
    const illegal: string[] = [];
    walk(initialDocument.screens[0].rootNode, (node, parent) => {
      if (parent && !LEGAL_CHILDREN[parent.type].includes(node.type)) illegal.push(`${parent.type} > ${node.type}`);
    });
    expect(illegal).toEqual([]);
  });
});
