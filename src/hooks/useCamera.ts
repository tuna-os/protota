import { useState, useCallback, useEffect, useEffectEvent, type RefObject } from "react";
import { useMockupStore } from "../store/mockupStore";

export const CANVAS_PADDING = 60;
export const CANVAS_BOTTOM_BAR_H = 48;
/** Rendered top margin for the focused screen after switching screens, as
 *  a fraction of the canvas height — scales with the viewport. */
const SCREEN_FOCUS_TOP_MARGIN_RATIO = 0.1;

/**
 * Compute new pan so that the world point under (mx, my) stays fixed
 * when zoom changes from oldZoom → newZoom.
 */
function zoomAtPoint(
  mx: number,
  my: number,
  oldZoom: number,
  newZoom: number,
  oldPan: { x: number; y: number },
  canvasW: number,
): { x: number; y: number } {
  const cx = canvasW / 2;
  const wy = (my - oldPan.y) / oldZoom;
  return {
    x: (mx - cx) * (1 - newZoom / oldZoom) + oldPan.x * (newZoom / oldZoom),
    y: my - wy * newZoom,
  };
}

/** Zoom/pan state and every operation that moves the camera: wheel, zoom
 *  shortcuts, fit-to-view, and panning to a screen. */
export function useCamera(
  canvasRef: RefObject<HTMLDivElement | null>,
  surfaceRef: RefObject<HTMLDivElement | null>,
) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  // --- Stable zoom helpers (effect events: stable identity, latest state) ---

  const zoomAtCenter = useCallback((factor: number) => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mx = rect.width / 2;
    const my = rect.height / 2;
    const oldZ = zoom;
    const newZ = Math.min(Math.max(oldZ * factor, 0.3), 2.5);
    setPan(zoomAtPoint(mx, my, oldZ, newZ, pan, rect.width));
    setZoom(newZ);
  }, [canvasRef, zoom, pan]);

  const resetView = useCallback(() => {
    const el = canvasRef.current;
    if (!el || useMockupStore.getState().doc.screens.length === 0) return;
    setPan({ x: 0, y: CANVAS_PADDING });
    setZoom(1);
  }, [canvasRef]);

  // Fit one screen (frame + label, measured from the laid-out DOM) inside
  // the visible canvas area: scale down — never up — and centre it. The
  // math accounts for two things the old mobile auto-fit ignored: the
  // surface's `50% 0` transform origin (scaling shifts the left edge
  // rightwards) and its `safe center` flex layout (the surface pins to the
  // canvas's left edge once wider than it). Ignoring them left the screen
  // pushed off the right edge on narrow viewports.
  const fitScreenToView = useCallback((idx: number) => {
    const el = canvasRef.current;
    const surface = surfaceRef.current;
    const screens = useMockupStore.getState().doc.screens;
    if (!el || !surface || screens.length === 0) return;
    const clampedIdx = Math.max(0, Math.min(idx, screens.length - 1));
    const frame = surface.querySelectorAll<HTMLElement>("[data-protota-flow-screen]")[clampedIdx];
    if (!frame) return;
    const margin = 16;
    const availW = el.clientWidth - margin * 2;
    const availH = el.clientHeight - CANVAS_BOTTOM_BAR_H - margin * 2;
    const frameW = frame.offsetWidth;
    const frameH = frame.offsetHeight;
    if (frameW <= 0 || frameH <= 0 || availW <= 0 || availH <= 0) return;
    const zoom = Math.max(Math.min(availW / frameW, availH / frameH, 1), 0.1);
    // Rendered position of a surface-local point (u, v), origin `50% 0`:
    //   x = surface.offsetLeft + surfW / 2 + pan.x + (u - surfW / 2) * zoom
    //   y = pan.y + v * zoom
    const surfW = surface.offsetWidth;
    const cu = frame.offsetLeft + frameW / 2;
    const cv = frame.offsetTop + frameH / 2;
    setPan({
      x: el.clientWidth / 2 - surface.offsetLeft - surfW / 2 - (cu - surfW / 2) * zoom,
      y: (el.clientHeight - CANVAS_BOTTOM_BAR_H) / 2 - cv * zoom,
    });
    setZoom(zoom);
  }, [canvasRef, surfaceRef]);

  // Fit ALL screens (the whole surface: padding + labels + every screen)
  // inside the visible canvas area and centre it. This is the bottom bar's
  // Fit button and the initial view mode — measured from the laid-out DOM
  // instead of the old constant-based estimate, which assumed desktop
  // padding.
  const handleZoomFit = useCallback(() => {
    const el = canvasRef.current;
    const surface = surfaceRef.current;
    if (!el || !surface || useMockupStore.getState().doc.screens.length === 0) return;
    const canvasW = el.clientWidth;
    const availH = el.clientHeight - CANVAS_BOTTOM_BAR_H;
    const surfW = surface.offsetWidth;
    const surfH = surface.offsetHeight;
    if (surfW <= 0 || surfH <= 0) return;
    const fitZoom = Math.min(canvasW / surfW, availH / surfH, 1.5);
    setZoom(fitZoom);
    // Centre the surface, correcting for its `safe center` layout offset
    // (pinned to the left edge once wider than the canvas) and the `50% 0`
    // transform origin; the old `x: 0` left wide content hanging off the
    // right edge on narrow viewports.
    setPan({
      x: canvasW / 2 - surface.offsetLeft - surfW / 2,
      y: (availH - surfH * fitZoom) / 2,
    });
  }, [canvasRef, surfaceRef]);

  // --- Wheel handler (effect event: stable identity, latest zoom/pan) ---

  const handleWheel = useEffectEvent((e: WheelEvent) => {
    const el = canvasRef.current;
    if (!el) return;
    const isOverCanvas = el.contains(e.target as Node);
      if ((e.ctrlKey || e.metaKey) && isOverCanvas) {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = e.deltaY > 0 ? 0.9 : 1.1;
        const oldZ = zoom;
        const newZ = Math.min(Math.max(oldZ * factor, 0.3), 2.5);
        setPan(zoomAtPoint(mx, my, oldZ, newZ, pan, rect.width));
        setZoom(newZ);
      } else if (e.shiftKey && isOverCanvas) {
        e.preventDefault();
        setPan((p) => ({ x: p.x - e.deltaY, y: p.y }));
      } else if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
        setPan((p) => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }));
      }
  });

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => el.removeEventListener("wheel", handleWheel);
  }, [canvasRef]);

  // --- Keyboard: zoom shortcuts (Ctrl+= / - / 0) — uses stable callbacks, no stale closure ---

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.target as HTMLElement)?.tagName === "INPUT" ||
        (e.target as HTMLElement)?.tagName === "TEXTAREA"
      )
        return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === "=" && mod) {
        e.preventDefault();
        zoomAtCenter(1.1);
      }
      if (e.key === "-" && mod) {
        e.preventDefault();
        zoomAtCenter(0.9);
      }
      if (e.key === "0" && mod) {
        e.preventDefault();
        resetView();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [resetView, zoomAtCenter]);

  // --- Custom events: zoom from MenuBar — uses stable callbacks, no stale closure ---

  useEffect(() => {
    const onZoomIn = () => zoomAtCenter(1.1);
    const onZoomOut = () => zoomAtCenter(0.9);
    const onZoomReset = () => resetView();
    window.addEventListener("protota:zoom-in", onZoomIn);
    window.addEventListener("protota:zoom-out", onZoomOut);
    window.addEventListener("protota:zoom-reset", onZoomReset);
    return () => {
      window.removeEventListener("protota:zoom-in", onZoomIn);
      window.removeEventListener("protota:zoom-out", onZoomOut);
      window.removeEventListener("protota:zoom-reset", onZoomReset);
    };
  }, [resetView, zoomAtCenter]);

  // --- Stable BottomBar zoom callbacks (additive, distinct from keyboard multiplicative) ---

  const handleZoomIn = useCallback(() => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mx = rect.width / 2;
    const my = rect.height / 2;
    const oldZ = zoom;
    const newZ = Math.min(oldZ + 0.1, 2.5);
    setPan(zoomAtPoint(mx, my, oldZ, newZ, pan, rect.width));
    setZoom(newZ);
  }, [canvasRef, zoom, pan]);

  const handleZoomOut = useCallback(() => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const mx = rect.width / 2;
    const my = rect.height / 2;
    const oldZ = zoom;
    const newZ = Math.max(oldZ - 0.1, 0.3);
    setPan(zoomAtPoint(mx, my, oldZ, newZ, pan, rect.width));
    setZoom(newZ);
  }, [canvasRef, zoom, pan]);

  const panToScreen = useCallback((idx: number) => {
    const el = canvasRef.current;
    const surface = surfaceRef.current;
    const screens = useMockupStore.getState().doc.screens;
    if (!el || !surface || screens.length === 0) return;
    const clampedIdx = Math.max(0, Math.min(idx, screens.length - 1));
    const frame = surface.querySelectorAll<HTMLElement>("[data-protota-flow-screen]")[clampedIdx];
    if (!frame) return;

    // Measured from the laid-out DOM (robust to the mobile padding override
    // and per-screen sizes), and corrected for the surface's layout offset
    // under `safe center` — when the surface is wider than the canvas it is
    // pinned to the left edge, not centred, so the old
    // `(surfaceW/2 - screenX - screenW/2) * zoom` formula drifted right.
    const currentZoom = zoom;
    const surfW = surface.offsetWidth;
    const cu = frame.offsetLeft + frame.offsetWidth / 2;
    const cv = frame.offsetTop;
    setPan({
      x: el.clientWidth / 2 - surface.offsetLeft - surfW / 2 - (cu - surfW / 2) * currentZoom,
      // Park the FRAME at the margin, not the surface: CANVAS_PADDING used
      // to stack with the surface's own 60px padding, landing the screen
      // ~120px below the canvas top.
      y: el.clientHeight * SCREEN_FOCUS_TOP_MARGIN_RATIO - cv * currentZoom,
    });
  }, [canvasRef, surfaceRef, zoom]);

  return {
    zoom, pan, setZoom, setPan,
    zoomAtCenter, resetView, fitScreenToView, handleZoomFit,
    handleZoomIn, handleZoomOut, panToScreen,
  };
}
