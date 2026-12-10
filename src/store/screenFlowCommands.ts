import { produce } from 'immer';
import type { MockupDocument, Screen, ScreenTemplateType } from '../types/mockup';
import { SCREEN_DEFAULTS, assertScreenTemplateType } from '../types/mockup';
import { uid, createRootNode } from './templates';

/**
 * Pure document commands for screens and flow edges (#477). Each takes a
 * MockupDocument plus explicit arguments and returns the next document. When
 * a command is a no-op, `doc` is the SAME reference as the input, so a
 * composing store can skip the history snapshot. Transient editor effects
 * (selection, delete notice, flow visibility) belong to the composing store.
 */

export type DeleteScreenResult =
  | { doc: MockupDocument; outcome: 'deleted'; index: number }
  | { doc: MockupDocument; outcome: 'unknown-screen' }
  | { doc: MockupDocument; outcome: 'last-screen' };

export function deleteScreenCommand(doc: MockupDocument, screenId: string): DeleteScreenResult {
  const index = doc.screens.findIndex((screen) => screen.id === screenId);
  if (index < 0) return { doc, outcome: 'unknown-screen' };
  if (doc.screens.length === 1) return { doc, outcome: 'last-screen' };
  const next = produce(doc, (draft) => {
    draft.screens.splice(index, 1);
    // Flow edges pointing at the deleted screen die with it, in the SAME
    // result, so undo restores screen + edges together.
    draft.edges = draft.edges.filter(
      (edge) => edge.sourceId !== screenId && edge.targetId !== screenId,
    );
  });
  return { doc: next, outcome: 'deleted', index };
}

export function updateScreenPropsCommand(
  doc: MockupDocument,
  screenId: string,
  props: Partial<Pick<Screen, 'width' | 'height' | 'title'>>,
): MockupDocument {
  if (!doc.screens.some((screen) => screen.id === screenId)) return doc;
  return produce(doc, (draft) => {
    const screen = draft.screens.find((s) => s.id === screenId);
    if (screen) Object.assign(screen, props);
  });
}

export function addScreenCommand(
  doc: MockupDocument,
  title: string,
  type: ScreenTemplateType,
): MockupDocument {
  assertScreenTemplateType(type);
  const defaults = SCREEN_DEFAULTS[type];
  return produce(doc, (draft) => {
    draft.screens.push({
      id: uid('screen'),
      title,
      type,
      width: defaults.width,
      height: defaults.height,
      rootNode: createRootNode(type, title),
    });
  });
}

export function setColorSchemeCommand(
  doc: MockupDocument,
  scheme: MockupDocument['colorScheme'],
): MockupDocument {
  if (doc.colorScheme === scheme) return doc;
  return produce(doc, (draft) => {
    draft.colorScheme = scheme;
  });
}

/** Self and duplicate edges are rejected; the same `doc` comes back. */
export function addEdgeCommand(
  doc: MockupDocument,
  sourceScreenId: string,
  targetScreenId: string,
): MockupDocument {
  if (sourceScreenId === targetScreenId) return doc;
  const duplicate = doc.edges.some(
    (edge) => edge.sourceId === sourceScreenId && edge.targetId === targetScreenId,
  );
  if (duplicate) return doc;
  return produce(doc, (draft) => {
    draft.edges.push({ id: uid('edge'), sourceId: sourceScreenId, targetId: targetScreenId });
  });
}

export function removeEdgeCommand(doc: MockupDocument, edgeId: string): MockupDocument {
  if (!doc.edges.some((edge) => edge.id === edgeId)) return doc;
  return produce(doc, (draft) => {
    draft.edges = draft.edges.filter((edge) => edge.id !== edgeId);
  });
}

export function clearCanvasCommand(doc: MockupDocument): MockupDocument {
  return { ...doc, edges: [], screens: [] };
}
