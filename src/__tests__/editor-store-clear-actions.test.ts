import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setScreenLookup, useEditorStore } from '../store/editorStore';

/**
 * EditorStore's cleanup actions (clearScreenSelection, clearNodeSelection,
 * resetSelection) and the selectScreen guard that depends on the registered
 * screen lookup. The store has no document dependency, so it is exercised
 * directly, without mockupStore.
 */
const initial = useEditorStore.getState();

beforeEach(() => {
  useEditorStore.setState(initial, true);
});

afterEach(() => {
  setScreenLookup(() => true);
});

describe('clearScreenSelection', () => {
  it('clears the active screen and the screen-selected flag when it is the deleted one', () => {
    useEditorStore.setState({ selectedScreenId: 's1', screenSelected: true });
    useEditorStore.getState().clearScreenSelection('s1');
    const state = useEditorStore.getState();
    expect(state.selectedScreenId).toBeNull();
    expect(state.screenSelected).toBe(false);
  });

  it('leaves the selection alone when a different screen was deleted', () => {
    useEditorStore.setState({ selectedScreenId: 's1', screenSelected: true });
    useEditorStore.getState().clearScreenSelection('s2');
    const state = useEditorStore.getState();
    expect(state.selectedScreenId).toBe('s1');
    expect(state.screenSelected).toBe(true);
  });

  it('does not touch the node selection', () => {
    useEditorStore.setState({ selectedScreenId: 's1', selectedNodeId: 'a', selectedNodeIds: ['a'] });
    useEditorStore.getState().clearScreenSelection('s1');
    const state = useEditorStore.getState();
    expect(state.selectedNodeId).toBe('a');
    expect(state.selectedNodeIds).toEqual(['a']);
  });
});

describe('clearNodeSelection', () => {
  it('removes deleted ids and makes the last surviving id the primary', () => {
    useEditorStore.setState({ selectedNodeId: 'c', selectedNodeIds: ['a', 'b', 'c'] });
    useEditorStore.getState().clearNodeSelection(['c']);
    const state = useEditorStore.getState();
    expect(state.selectedNodeIds).toEqual(['a', 'b']);
    expect(state.selectedNodeId).toBe('b');
  });

  it('keeps the primary when a non-primary id is removed', () => {
    useEditorStore.setState({ selectedNodeId: 'c', selectedNodeIds: ['a', 'b', 'c'] });
    useEditorStore.getState().clearNodeSelection(['a']);
    const state = useEditorStore.getState();
    expect(state.selectedNodeIds).toEqual(['b', 'c']);
    expect(state.selectedNodeId).toBe('c');
  });

  it('empties the selection and nulls the primary when every id is removed', () => {
    useEditorStore.setState({ selectedNodeId: 'b', selectedNodeIds: ['a', 'b'] });
    useEditorStore.getState().clearNodeSelection(['a', 'b', 'unrelated']);
    const state = useEditorStore.getState();
    expect(state.selectedNodeIds).toEqual([]);
    expect(state.selectedNodeId).toBeNull();
  });

  it('is a no-op for ids that were not selected', () => {
    useEditorStore.setState({ selectedNodeId: 'a', selectedNodeIds: ['a'] });
    useEditorStore.getState().clearNodeSelection(['zzz']);
    const state = useEditorStore.getState();
    expect(state.selectedNodeIds).toEqual(['a']);
    expect(state.selectedNodeId).toBe('a');
  });
});

describe('resetSelection', () => {
  const dirty = {
    selectedNodeId: 'a',
    selectedNodeIds: ['a', 'b'],
    selectedScreenId: 's9',
    screenSelected: true,
    screenDeleteNotice: 'Cannot delete the last screen',
    showAddScreenModal: true,
    showFlows: true,
  };

  it('clears selection and canvas chrome and points at the given screen', () => {
    useEditorStore.setState(dirty);
    useEditorStore.getState().resetSelection('s1');
    const state = useEditorStore.getState();
    expect(state.selectedNodeId).toBeNull();
    expect(state.selectedNodeIds).toEqual([]);
    expect(state.selectedScreenId).toBe('s1');
    expect(state.screenSelected).toBe(false);
    expect(state.screenDeleteNotice).toBeNull();
    expect(state.showAddScreenModal).toBe(false);
    expect(state.showFlows).toBe(false);
  });

  it('leaves no active screen when the document has none', () => {
    useEditorStore.setState(dirty);
    useEditorStore.getState().resetSelection(null);
    expect(useEditorStore.getState().selectedScreenId).toBeNull();
  });
});

describe('selectScreen', () => {
  it('ignores a screen the registered lookup does not know', () => {
    setScreenLookup((id) => id === 's1');
    useEditorStore.setState({ selectedScreenId: 's1', selectedNodeId: 'a', selectedNodeIds: ['a'] });
    useEditorStore.getState().selectScreen('gone');
    const state = useEditorStore.getState();
    expect(state.selectedScreenId).toBe('s1');
    expect(state.screenSelected).toBe(false);
    expect(state.selectedNodeIds).toEqual(['a']);
  });

  it('selecting null drops the screen selection but keeps the active-screen context', () => {
    useEditorStore.setState({ selectedScreenId: 's1', screenSelected: true });
    useEditorStore.getState().selectScreen(null);
    const state = useEditorStore.getState();
    expect(state.screenSelected).toBe(false);
    expect(state.selectedScreenId).toBe('s1');
  });
});
