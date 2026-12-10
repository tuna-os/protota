/**
 * planWriteback patch builders (src/utils/writebackPlan.ts): what each edit kind
 * writes into a Blueprint file when the property, layout block or styles list
 * is absent, present, or cleared. writeback-core.test.ts covers one edit of
 * each family on a template bundle and writeback-diff.test.ts covers the
 * document diff; this file pins the source text the patches produce, so a
 * change to indentation, placement or what is left behind is a visible
 * decision rather than a silent rewrite of someone's .blp file.
 */
import { describe, expect, it } from 'vitest';
import { planWriteback } from '../utils/writebackPlan';
import { blueprintBundleToDocument } from '../utils/blueprint';
import type { AdwNode, MockupDocument } from '../types/mockup';

const BLP = `using Gtk 4.0;
using Adw 1;

Gtk.Box root {
  orientation: vertical;
  Gtk.Button ok {
    label: "OK";
    styles [ "suggested-action" ]
  }
  Gtk.Label note {}
  Gtk.Button plain {
    label: "Plain";
    layout {
      column: 1;
    }
  }
  Gtk.Button bare {}
  $Missing missing {}
}
`;

const files = [{ path: 'a.blp', content: BLP }];

const find = (doc: MockupDocument, id: string): AdwNode => {
  let found: AdwNode | null = null;
  const visit = (node: AdwNode) => {
    if (node.id === id) found = node;
    node.children?.forEach(visit);
  };
  doc.screens.forEach((screen) => visit(screen.rootNode));
  if (!found) throw new Error(`node ${id} not found`);
  return found;
};

const plan = (mutate: (doc: MockupDocument) => void) => {
  const original = blueprintBundleToDocument(files, 'a.blp');
  const edited = structuredClone(original);
  mutate(edited);
  return planWriteback({ files, entry: 'a.blp', editedDocument: edited });
};

const newButton = (id: string, title: string): AdwNode => ({ id, type: 'button', title, children: [] });

describe('planWriteback: set on a property absent from source', () => {
  it('inserts the statement at the top of a multi-line body, indented one level in', () => {
    const result = plan((doc) => { (find(doc, 'root') as AdwNode & { spacing: number }).spacing = 8; });
    expect(result.unsupported).toEqual([]);
    expect(result.changedFiles.get('a.blp')).toBe(BLP.replace('Gtk.Box root {\n', 'Gtk.Box root {\n  spacing: 8;\n'));
    expect(result.touched).toEqual([{ path: 'a.blp', label: 'spacing: 8;' }]);
  });

  it('expands an empty one-line body so the closing brace stays on its own line', () => {
    const result = plan((doc) => { find(doc, 'note').title = 'Hi'; });
    expect(result.changedFiles.get('a.blp')).toBe(
      BLP.replace('Gtk.Label note {}', 'Gtk.Label note {\n    label: "Hi";\n  }'),
    );
  });
});

describe('planWriteback: layout properties', () => {
  it('rewrites only the value of a property already in the layout block', () => {
    const result = plan((doc) => { (find(doc, 'plain') as AdwNode & { column: number }).column = 2; });
    expect(result.changedFiles.get('a.blp')).toBe(BLP.replace('column: 1;', 'column: 2;'));
    expect(result.touched).toEqual([{ path: 'a.blp', label: 'column: 2' }]);
  });

  it('adds a new property to an existing layout block', () => {
    const result = plan((doc) => { (find(doc, 'plain') as AdwNode & { row: number }).row = 3; });
    expect(result.changedFiles.get('a.blp')).toBe(BLP.replace('layout {\n', 'layout {\n      row: 3;\n'));
  });

  it('creates a layout block when the widget has none', () => {
    const result = plan((doc) => { (find(doc, 'ok') as AdwNode & { column: number }).column = 3; });
    expect(result.changedFiles.get('a.blp')).toBe(
      BLP.replace('Gtk.Button ok {\n', 'Gtk.Button ok {\n    layout {\n      column: 3;\n    }\n'),
    );
  });
});

describe('planWriteback: unset', () => {
  it('deletes the whole statement, leaving its neighbours alone', () => {
    const result = plan((doc) => { find(doc, 'plain').title = ''; });
    expect(result.changedFiles.get('a.blp')).toBe(BLP.replace('    label: "Plain";\n', ''));
    expect(result.touched).toEqual([{ path: 'a.blp', label: 'remove label' }]);
  });

  it('removes a layout property from the layout block, not from the widget body', () => {
    const result = plan((doc) => { delete (find(doc, 'plain') as AdwNode & { column?: number }).column; });
    const next = result.changedFiles.get('a.blp')!;
    expect(next).not.toContain('column');
    expect(next).toContain('label: "Plain";');
  });

  it('writes nothing for a property that was never in source', () => {
    const result = plan((doc) => { find(doc, 'note').title = ''; });
    expect(result.unsupported).toEqual([]);
    expect(result.changedFiles.size).toBe(0);
    expect(result.touched).toEqual([]);
  });
});

describe('planWriteback: styles', () => {
  it('rewrites the list in place when a style class is added', () => {
    const result = plan((doc) => { (find(doc, 'ok') as AdwNode & { destructive: boolean }).destructive = true; });
    expect(result.changedFiles.get('a.blp')).toBe(
      BLP.replace('styles [ "suggested-action" ]', 'styles [ "suggested-action", "destructive-action" ]'),
    );
  });

  it('drops the styles statement when no class is left', () => {
    const result = plan((doc) => {
      const ok = find(doc, 'ok') as AdwNode & { suggested: boolean };
      ok.suggested = false;
      ok.styleClasses = '';
    });
    expect(result.changedFiles.get('a.blp')).toBe(BLP.replace('    styles [ "suggested-action" ]\n', ''));
    expect(result.touched).toEqual([{ path: 'a.blp', label: 'remove styles' }]);
  });

  it('adds a styles statement to a widget that had none', () => {
    const result = plan((doc) => { (find(doc, 'note') as AdwNode & { flat: boolean }).flat = true; });
    expect(result.changedFiles.get('a.blp')).toBe(
      BLP.replace('Gtk.Label note {}', 'Gtk.Label note {\n    styles [ "flat" ]\n  }'),
    );
  });

  it('writes nothing when a widget with no styles is toggled to none', () => {
    const result = plan((doc) => { (find(doc, 'note') as AdwNode & { flat: boolean }).flat = false; });
    expect(result.changedFiles.size).toBe(0);
  });
});

describe('planWriteback: insert and remove', () => {
  it('appends a new child before the parent closing brace when it has no following sibling', () => {
    const result = plan((doc) => { find(doc, 'root').children!.push(newButton('extra', 'X')); });
    expect(result.changedFiles.get('a.blp')).toBe(
      BLP.replace('  $Missing missing {}\n', '  $Missing missing {}\n  Gtk.Button extra {\n    label: "X";\n  }\n'),
    );
    expect(result.touched).toEqual([{ path: 'a.blp', label: 'insert button "extra"' }]);
  });

  it('places a new child on the line of the sibling that follows it', () => {
    const result = plan((doc) => { find(doc, 'root').children!.splice(1, 0, newButton('extra', 'X')); });
    expect(result.changedFiles.get('a.blp')).toBe(
      BLP.replace('  Gtk.Label note {}\n', '  Gtk.Button extra {\n    label: "X";\n  }\n  Gtk.Label note {}\n'),
    );
  });

  it('removes a deleted one-line child together with its line', () => {
    const result = plan((doc) => {
      const root = find(doc, 'root');
      root.children = root.children!.filter((child) => child.id !== 'note');
    });
    expect(result.changedFiles.get('a.blp')).toBe(BLP.replace('  Gtk.Label note {}\n', ''));
    expect(result.touched).toEqual([{ path: 'a.blp', label: 'remove label "note"' }]);
  });

  it('reports an insert into a template that is not in the bundle instead of guessing', () => {
    const result = plan((doc) => { find(doc, 'missing').children!.push(newButton('extra', 'X')); });
    expect(result.unsupported).toEqual(['cannot insert into "missing": its template is not part of the bundle.']);
    expect(result.changedFiles.size).toBe(0);
  });
});
