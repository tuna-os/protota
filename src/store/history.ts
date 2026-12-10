import type { MockupDocument } from '../types/mockup';

export const MAX_HISTORY = 50;

export interface History {
  history: MockupDocument[];
  historyIndex: number;
}

/** Record `doc` as the newest step: drop the redo tail, cap at MAX_HISTORY. */
export function pushHistory(state: History, doc: MockupDocument): History {
  const history = state.history.slice(0, state.historyIndex + 1);
  if (history.length >= MAX_HISTORY) history.shift();
  history.push(doc);
  return { history, historyIndex: history.length - 1 };
}

/** Step back; null at the oldest entry. */
export function undoHistory(state: History): { doc: MockupDocument; historyIndex: number } | null {
  if (state.historyIndex <= 0) return null;
  const historyIndex = state.historyIndex - 1;
  return { doc: state.history[historyIndex], historyIndex };
}

/** Step forward; null at the newest entry. */
export function redoHistory(state: History): { doc: MockupDocument; historyIndex: number } | null {
  if (state.historyIndex >= state.history.length - 1) return null;
  const historyIndex = state.historyIndex + 1;
  return { doc: state.history[historyIndex], historyIndex };
}
