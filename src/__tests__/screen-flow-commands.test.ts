import { describe, expect, it } from 'vitest';
import { initialDocument } from '../store/templates';
import {
  addEdgeCommand,
  addScreenCommand,
  clearCanvasCommand,
  deleteScreenCommand,
  removeEdgeCommand,
  setColorSchemeCommand,
  updateScreenPropsCommand,
} from '../store/screenFlowCommands';
import type { MockupDocument } from '../types/mockup';

const twoScreens = (): MockupDocument =>
  addScreenCommand(initialDocument, 'Second', 'standard');

describe('screen/flow commands', () => {
  it('addScreen appends a screen and leaves the input untouched', () => {
    const next = addScreenCommand(initialDocument, 'Extra', 'standard');
    expect(next.screens).toHaveLength(initialDocument.screens.length + 1);
    expect(next.screens.at(-1)?.title).toBe('Extra');
  });

  it('addScreen rejects an unknown template type', () => {
    expect(() => addScreenCommand(initialDocument, 'x', 'bogus' as never)).toThrow();
  });

  it('deleteScreen reports the last screen and returns the same doc', () => {
    const solo = { ...initialDocument, screens: initialDocument.screens.slice(0, 1) };
    const result = deleteScreenCommand(solo, solo.screens[0].id);
    expect(result.outcome).toBe('last-screen');
    expect(result.doc).toBe(solo);
  });

  it('deleteScreen on an unknown id is a no-op', () => {
    const doc = twoScreens();
    const result = deleteScreenCommand(doc, 'nope');
    expect(result.outcome).toBe('unknown-screen');
    expect(result.doc).toBe(doc);
  });

  it('deleteScreen removes attached edges in the same result', () => {
    const doc0 = twoScreens();
    const [a, b] = doc0.screens;
    const doc = addEdgeCommand(doc0, a.id, b.id);
    expect(doc.edges).toHaveLength(1);
    const result = deleteScreenCommand(doc, b.id);
    expect(result.outcome).toBe('deleted');
    expect(result.doc.screens.map((s) => s.id)).not.toContain(b.id);
    expect(result.doc.edges).toHaveLength(0);
    if (result.outcome === 'deleted') expect(result.index).toBe(1);
  });

  it('addEdge rejects self and duplicate edges by returning the same doc', () => {
    const doc0 = twoScreens();
    const [a, b] = doc0.screens;
    expect(addEdgeCommand(doc0, a.id, a.id)).toBe(doc0);
    const doc = addEdgeCommand(doc0, a.id, b.id);
    expect(doc).not.toBe(doc0);
    expect(addEdgeCommand(doc, a.id, b.id)).toBe(doc);
  });

  it('removeEdge on an unknown id is a no-op', () => {
    const doc = twoScreens();
    expect(removeEdgeCommand(doc, 'nope')).toBe(doc);
    const [a, b] = doc.screens;
    const withEdge = addEdgeCommand(doc, a.id, b.id);
    expect(removeEdgeCommand(withEdge, withEdge.edges[0].id).edges).toHaveLength(0);
  });

  it('updateScreenProps patches a screen and ignores unknown ids', () => {
    const doc = twoScreens();
    const id = doc.screens[0].id;
    expect(updateScreenPropsCommand(doc, id, { title: 'Renamed' }).screens[0].title).toBe('Renamed');
    expect(updateScreenPropsCommand(doc, 'nope', { title: 'x' })).toBe(doc);
  });

  it('setColorScheme is a no-op for the current scheme', () => {
    const light = setColorSchemeCommand(initialDocument, 'light');
    expect(setColorSchemeCommand(light, 'light')).toBe(light);
    expect(setColorSchemeCommand(light, 'dark').colorScheme).toBe('dark');
  });

  it('clearCanvas empties screens and edges only', () => {
    const doc = twoScreens();
    const cleared = clearCanvasCommand(doc);
    expect(cleared.screens).toEqual([]);
    expect(cleared.edges).toEqual([]);
    expect(cleared.colorScheme).toBe(doc.colorScheme);
  });
});
