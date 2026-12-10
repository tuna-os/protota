import type { MockupDocument } from '../types/mockup';

export const MAX_HISTORY = 50;

export interface HistoryState {
  history: MockupDocument[];
  historyIndex: number;
}

export function initialHistory(doc: MockupDocument): HistoryState {
  return { history: [doc], historyIndex: 0 };
}

/** Append a snapshot: drops redo entries, then evicts the oldest past the cap. */
export function commitSnapshot(state: HistoryState, doc: MockupDocument): HistoryState {
  const history = state.history.slice(0, state.historyIndex + 1);
  if (history.length >= MAX_HISTORY) history.shift();
  history.push(doc);
  return { history, historyIndex: history.length - 1 };
}

/** Move the cursor by one step; null when already at that end. */
export function stepHistory(
  state: HistoryState,
  direction: -1 | 1,
): (HistoryState & { doc: MockupDocument }) | null {
  const historyIndex = state.historyIndex + direction;
  if (historyIndex < 0 || historyIndex >= state.history.length) return null;
  return { history: state.history, historyIndex, doc: state.history[historyIndex] };
}

/**
 * Nested-transaction bookkeeping. While any scope is open, mutations advance
 * the document but must not snapshot; only the outermost transaction commits.
 */
export function createTransactionScope() {
  let depth = 0;
  return {
    get active(): boolean {
      return depth > 0;
    },
    /** Run fn with snapshots suspended, without committing afterwards. */
    suspend<T>(fn: () => T): T {
      depth += 1;
      try {
        return fn();
      } finally {
        depth -= 1;
      }
    },
    /**
     * Run fn as one transaction. The outermost call commits once if the
     * document changed — also when fn throws, which then propagates.
     */
    run(fn: () => void, readDoc: () => MockupDocument, commit: (doc: MockupDocument) => void): void {
      if (depth > 0) { fn(); return; }
      const before = readDoc();
      try {
        depth += 1;
        fn();
      } finally {
        depth -= 1;
        const after = readDoc();
        if (after !== before) commit(after);
      }
    },
  };
}
