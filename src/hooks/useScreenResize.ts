import { useState, useRef, useCallback, type PointerEvent as ReactPointerEvent } from "react";
import { useMockupStore } from "../store/mockupStore";
import { TOUCH_GESTURE_START_EVENT } from "./useTouchPanZoom";

/** Smallest usable screen edge — matches nothing in GNOME below a phone. */
const MIN_SCREEN_SIZE = 200;

export function useScreenResize(zoom: number) {
  // --- Screen resize (#): drag handles on the screen frame ---
  //
  // Same preview/commit split as drag-and-drop (src/dnd/): while the gesture
  // is in flight only this ephemeral state changes — the renderer previews
  // from it — and pointerup commits exactly one updateScreenProps, which is
  // exactly one undo entry and one Blueprint persistence write.
  const [resizePreview, setResizePreview] = useState<{ screenId: string; width: number; height: number } | null>(null);
  const resizingRef = useRef(false);

  const handleResizePointerDown = useCallback((
    e: ReactPointerEvent,
    screenId: string,
    axes: { x: boolean; y: boolean },
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const screen = useMockupStore.getState().doc.screens.find((s) => s.id === screenId);
    if (!screen) return;
    const start = { x: e.clientX, y: e.clientY, width: screen.width, height: screen.height };
    const gestureZoom = zoom || 1;
    let latest = { width: screen.width, height: screen.height };
    let cancelled = false;
    resizingRef.current = true;
    document.body.style.userSelect = "none";
    document.body.style.cursor = axes.x && axes.y ? "nwse-resize" : axes.x ? "ew-resize" : "ns-resize";

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener(TOUCH_GESTURE_START_EVENT, onTouchGesture);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      resizingRef.current = false;
      setResizePreview(null);
    };

    // A second touch pointer starts a two-finger pan/pinch: cancel the
    // resize without committing, exactly like Escape.
    const onTouchGesture = () => {
      cancelled = true;
      cleanup();
    };

    const onMove = (ev: PointerEvent) => {
      if (cancelled) return;
      latest = {
        width: axes.x
          ? Math.max(MIN_SCREEN_SIZE, Math.round(start.width + (ev.clientX - start.x) / gestureZoom))
          : start.width,
        height: axes.y
          ? Math.max(MIN_SCREEN_SIZE, Math.round(start.height + (ev.clientY - start.y) / gestureZoom))
          : start.height,
      };
      setResizePreview({ screenId, ...latest });
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.stopPropagation();
        cancelled = true;
        cleanup();
      }
    };

    const onUp = () => {
      const commit = !cancelled && (latest.width !== start.width || latest.height !== start.height);
      cleanup();
      // ONE document mutation → one undo snapshot for the whole gesture.
      if (commit) useMockupStore.getState().updateScreenProps(screenId, latest);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener(TOUCH_GESTURE_START_EVENT, onTouchGesture);
  }, [zoom]);

  return { resizePreview, handleResizePointerDown };
}
