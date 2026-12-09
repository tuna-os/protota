import { create } from 'zustand';
import { toggleSelection, unionSelection } from '../utils/selection';

/**
 * EditorStore owns UI/editor state (selection, modals, canvas chrome) that does not
 * persist with the document and does not participate in undo/redo (#360). It is the
 * only owner of these fields: mockupStore's document operations that invalidate a
 * selection (delete, cut, screen delete) update it through this store.
 */
export interface EditorState {
  /** Primary (last-selected) node — what the inspector and single-node ops use. */
  selectedNodeId: string | null;
  /**
   * Ordered multi-selection (#79, penpot-study.md §3). The primary is always
   * the last element; `selectedNodeId` mirrors it. Editor state, never
   * document state — selection does not go through pushSnapshot/undo.
   */
  selectedNodeIds: string[];
  selectedScreenId: string | null;
  /**
   * Whole-screen selection (#138). `selectedScreenId` alone is the *active
   * screen context* (it always points somewhere so the inspector, command
   * palette, and render targeting have a screen to talk about); this flag
   * marks it as an explicit selection of the screen itself. Screen and node
   * selection are mutually exclusive: `selectScreen` clears the node
   * selection, and every node-selection action clears this flag — so the
   * global Delete shortcut (which keys off `selectedNodeId(s)`) can never
   * double-handle a screen deletion. Editor state, never undoable.
   */
  screenSelected: boolean;
  /**
   * Visible reason the last deleteScreen refused (the last-screen rule).
   * Transient editor chrome; surfaces show it briefly and clear it.
   */
  screenDeleteNotice: string | null;
  showAddScreenModal: boolean;
  /** Flow-edge connectors between screens (#11) drawn on the canvas. */
  showFlows: boolean;

  selectNode: (nodeId: string | null, screenId?: string) => void;
  /** Ctrl/Cmd-click: toggle membership; primary becomes the last element. */
  toggleNodeSelection: (nodeId: string, screenId?: string) => void;
  /** Replace (or with `additive`, union into) the selection with `ids`. */
  selectNodes: (ids: string[], screenId?: string, additive?: boolean) => void;
  /**
   * Select a whole screen (#138): title click on canvas, screen row in the
   * Layers panel. Clears the node selection (see `screenSelected`). Passing
   * null clears the screen selection but keeps the active-screen context.
   */
  selectScreen: (screenId: string | null) => void;
  clearScreenDeleteNotice: () => void;
  setShowAddScreenModal: (show: boolean) => void;
  toggleShowFlows: () => void;

  // Cleanup hooks for when mockupStore modifies the document
  /** Clear selection referencing a deleted screen. */
  clearScreenSelection: (screenId: string) => void;
  /** Remove deleted nodes from selection. */
  clearNodeSelection: (nodeIds: string[]) => void;
  /** Full reset (e.g., when the document is cleared). */
  resetSelection: (initialScreenId: string | null) => void;
}

/**
 * Whether a screen id names a screen of the live document. The document lives in
 * mockupStore, which depends on this store, so it registers the lookup here
 * (setScreenLookup) instead of this store importing it back.
 */
let screenExists: (screenId: string) => boolean = () => true;

export function setScreenLookup(lookup: (screenId: string) => boolean): void {
  screenExists = lookup;
}

export const useEditorStore = create<EditorState>((set, get) => ({
  selectedNodeId: null,
  selectedNodeIds: [],
  selectedScreenId: null,
  screenSelected: false,
  screenDeleteNotice: null,
  showAddScreenModal: false,
  showFlows: false,

  selectNode: (nodeId, screenId) =>
    set({
      selectedNodeId: nodeId,
      selectedNodeIds: nodeId ? [nodeId] : [],
      selectedScreenId: screenId ?? get().selectedScreenId,
      screenSelected: false,
    }),

  toggleNodeSelection: (nodeId, screenId) => {
    const selectedNodeIds = toggleSelection(get().selectedNodeIds, nodeId);
    set({
      selectedNodeIds,
      selectedNodeId: selectedNodeIds[selectedNodeIds.length - 1] ?? null,
      selectedScreenId: screenId ?? get().selectedScreenId,
      screenSelected: false,
    });
  },

  selectNodes: (ids, screenId, additive) => {
    const selectedNodeIds = additive ? unionSelection(get().selectedNodeIds, ids) : [...ids];
    set({
      selectedNodeIds,
      selectedNodeId: selectedNodeIds[selectedNodeIds.length - 1] ?? null,
      selectedScreenId: screenId ?? get().selectedScreenId,
      screenSelected: false,
    });
  },

  selectScreen: (screenId) => {
    if (screenId === null) {
      set({ screenSelected: false });
      return;
    }
    if (!screenExists(screenId)) return;
    // Screen selection replaces node selection (mutual exclusion, #138):
    // with no selected node ids, the global Delete shortcut no-ops and the
    // canvas/panel handlers own the whole-screen deletion.
    set({
      selectedScreenId: screenId,
      screenSelected: true,
      selectedNodeId: null,
      selectedNodeIds: [],
    });
  },

  clearScreenDeleteNotice: () => {
    if (get().screenDeleteNotice !== null) set({ screenDeleteNotice: null });
  },

  setShowAddScreenModal: (show) => set({ showAddScreenModal: show }),

  toggleShowFlows: () => set({ showFlows: !get().showFlows }),

  clearScreenSelection: (screenId) => {
    if (get().selectedScreenId === screenId) {
      set({ selectedScreenId: null, screenSelected: false });
    }
  },

  clearNodeSelection: (nodeIds) => {
    const surviving = get().selectedNodeIds.filter((id) => !nodeIds.includes(id));
    set({
      selectedNodeIds: surviving,
      selectedNodeId: surviving[surviving.length - 1] ?? null,
    });
  },

  resetSelection: (initialScreenId) => {
    set({
      selectedNodeId: null,
      selectedNodeIds: [],
      selectedScreenId: initialScreenId ?? null,
      screenSelected: false,
      screenDeleteNotice: null,
      showAddScreenModal: false,
      showFlows: false,
    });
  },
}));

// Re-export selection utilities so EditorStore consumers do not need a second import.
export { toggleSelection, unionSelection } from '../utils/selection';
