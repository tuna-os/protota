import { useEffect, useEffectEvent, type RefObject } from "react";
import { useMockupStore } from "../store/mockupStore";
import { useEditorStore } from "../store/editorStore";
import { useDndStore } from "../dnd/dndStore";
import { resolveDropTarget } from "../dnd/dropResolution";
import { noteDropQuantise } from "../dnd/quantise";
import { findNodeById } from "../utils/treeHelpers";
import type { AdwNodeType } from "../types/mockup";
import { TOUCH_GESTURE_START_EVENT } from "./useTouchPanZoom";

export function useNodeDrag(
  canvasRef: RefObject<HTMLDivElement | null>,
  spaceDown: RefObject<boolean>,
  isPanningRef: RefObject<boolean>,
  touchGestureActiveRef: RefObject<boolean>,
) {
  // Reparent drag: pointer-drag the selected node into another container.
  // A small movement threshold separates click from drag; pointer capture
  // keeps the gesture alive outside the screen frame; Escape cancels; the
  // drop commits one moveNode (one undo entry).
  const handleNodePointerDown = useEffectEvent((e: PointerEvent) => {
    if (e.button !== 0 || spaceDown.current || isPanningRef.current) return;
    if (touchGestureActiveRef.current) return;
    const sourceEl = (e.target as Element).closest?.("[data-node-id]") as HTMLElement | null;
    if (!sourceEl) return;
    const nodeId = sourceEl.dataset.nodeId!;
    const store = useMockupStore.getState();
    if (nodeId !== useEditorStore.getState().selectedNodeId) return;
    // Screen roots are anchors, not draggable layers.
    if (store.doc.screens.some((s) => s.rootNode.id === nodeId)) return;
    let draggedType: AdwNodeType | null = null;
    for (const screen of store.doc.screens) {
      const found = findNodeById([screen.rootNode], nodeId);
      if (found) { draggedType = found.type; break; }
    }
    if (!draggedType) return;

    const gesture = {
      startX: e.clientX, startY: e.clientY,
      active: false, cancelled: false,
    };
    const pointerId = e.pointerId;
    const dnd = useDndStore.getState();

    const cleanupVisuals = () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    const onMove = (ev: PointerEvent) => {
      if (gesture.cancelled) return;
      if (!gesture.active) {
        if (Math.hypot(ev.clientX - gesture.startX, ev.clientY - gesture.startY) < 5) return;
        gesture.active = true;
        dnd.startDrag({ kind: "node", nodeId });
        try { sourceEl.setPointerCapture(pointerId); } catch { /* capture is best-effort */ }
        document.body.style.userSelect = "none";
      }
      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
      const inCanvas = hit && canvasRef.current?.contains(hit);
      const target = inCanvas
        ? resolveDropTarget(useMockupStore.getState().doc, hit, ev.clientX, ev.clientY, {
            draggedType: draggedType!,
            excludeNodeId: nodeId,
          })
        : null;
      dnd.setTarget(target);
      document.body.style.cursor = target ? "grabbing" : "not-allowed";
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && gesture.active && !gesture.cancelled) {
        ev.stopPropagation();
        gesture.cancelled = true;
        dnd.endDrag();
        removeListeners();
        cleanupVisuals();
      }
    };

    // A second touch pointer starts a two-finger pan/pinch: cancel the
    // reparent gesture cleanly, exactly like Escape.
    const onTouchGesture = () => {
      if (!gesture.cancelled && gesture.active) dnd.endDrag();
      gesture.cancelled = true;
      removeListeners();
      cleanupVisuals();
    };

    const removeListeners = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener(TOUCH_GESTURE_START_EVENT, onTouchGesture);
    };

    const onUp = () => {
      removeListeners();
      cleanupVisuals();
      if (gesture.active) {
        // The click that follows a completed drag must not re-run selection
        // or the canvas deselect.
        const swallowClick = (ce: MouseEvent) => { ce.stopPropagation(); ce.preventDefault(); };
        window.addEventListener("click", swallowClick, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", swallowClick, true), 150);
      }
      const { target, endDrag } = useDndStore.getState();
      if (gesture.active && !gesture.cancelled && target) {
        // One mutation, one undo entry. The resolved slot is authoritative:
        // an unslotted container clears any stale slot from the old parent.
        useMockupStore.getState().moveNode(nodeId, target.parentId, target.index, target.slot ?? "");
        noteDropQuantise(useMockupStore.getState().doc, target.parentId, target.screenId);
      }
      endDrag();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener(TOUCH_GESTURE_START_EVENT, onTouchGesture);
  });

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    el.addEventListener("pointerdown", handleNodePointerDown);
    return () => el.removeEventListener("pointerdown", handleNodePointerDown);
  }, [canvasRef]);
}
