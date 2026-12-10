import React, { useRef, useCallback, useEffect, useMemo } from "react";
import { useMockupStore } from "../store/mockupStore";
import { useEditorStore } from "../store/editorStore";
import { AdwaitaRenderer } from "./AdwaitaRenderer";
import { CanvasErrorBoundary } from "./CanvasErrorBoundary";
import { BottomBar } from "./BottomBar";
import { useDndStore } from "../dnd/dndStore";
import { resolveDropTarget } from "../dnd/dropResolution";
import { DropIndicator } from "../dnd/DropIndicator";
import { QuantiseHintChip } from "../dnd/QuantiseHint";
import { noteDropQuantise } from "../dnd/quantise";
import { activeBreakpoints, breakpointOverrides, type ActiveBreakpoint } from "../utils/breakpoints";
import type { AdwNode } from "../types/mockup";
import { useTouchPanZoom } from "../hooks/useTouchPanZoom";
import { useFlowPaths } from "../hooks/useFlowPaths";
import { useCamera, CANVAS_PADDING } from "../hooks/useCamera";
import { usePanInput } from "../hooks/usePanInput";
import { useNodeDrag } from "../hooks/useNodeDrag";
import { useMarqueeSelect } from "../hooks/useMarqueeSelect";
import { useScreenResize } from "../hooks/useScreenResize";
import { useScreenFocus } from "../hooks/useScreenFocus";
import { PreviewOverlay } from "./PreviewOverlay";
import { SelectionOverlay } from "./SelectionOverlay";

const CANVAS_GAP = 40;

export const ViewportCanvas: React.FC = () => {
  const { doc } = useMockupStore();
  const {
    selectNode, showFlows, selectScreen, selectedScreenId, screenSelected, screenDeleteNotice,
    clearScreenDeleteNotice,
  } = useEditorStore();

  const canvasRef = useRef<HTMLDivElement>(null);
  // Transformed canvas surface (also anchors the flow overlay further down).
  const surfaceRef = useRef<HTMLDivElement>(null);

  const {
    zoom, pan, setZoom, setPan,
    resetView, fitScreenToView, handleZoomFit, handleZoomIn, handleZoomOut, panToScreen,
  } = useCamera(canvasRef, surfaceRef);

  // Two-finger pan + pinch zoom (touch only; self-contained hook). The hook
  // mirrors its options each render, so passing zoom/pan by value always
  // reads the latest at gesture time.
  const { isTouchGesturing, touchGestureActiveRef } = useTouchPanZoom({
    canvasRef,
    surfaceRef,
    zoom,
    pan,
    setPan,
    setZoom,
    minZoom: 0.3,
    maxZoom: 2.5,
  });

  const {
    isPanning, spaceHeld, spaceDown, isPanningRef,
    handleMouseDown, handleMouseMove, handleMouseUp,
  } = usePanInput(canvasRef, pan, setPan, selectNode);

  const handleCanvasClick = useCallback(() => {
    canvasRef.current?.focus();
    // Clears BOTH node and screen selection: selectNode(null) resets the
    // node ids and drops the screenSelected flag (see mockupStore).
    selectNode(null);
  }, [selectNode]);

  // --- Screen selection (#138) ---
  //
  // Clicking the screen title selects the whole screen. Delete/Backspace is
  // handled canvas-locally (the canvas owns focus after the title click):
  // screen selection cleared the node selection, so the global App.tsx
  // Delete shortcut no-ops — no double handling. Unifying this into the
  // global shortcut can follow after the App/TopBar refactor.
  const handleScreenTitleClick = useCallback((e: React.MouseEvent, screenId: string) => {
    e.stopPropagation();
    canvasRef.current?.focus();
    selectScreen(screenId);
  }, [selectScreen]);

  const handleCanvasKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return;
    const { screenSelected, selectedScreenId } = useEditorStore.getState();
    if (!screenSelected || !selectedScreenId) return;
    e.preventDefault();
    e.stopPropagation();
    useMockupStore.getState().deleteScreen(selectedScreenId);
  }, []);

  // The last-screen refusal notice is transient chrome: show, then clear.
  useEffect(() => {
    if (!screenDeleteNotice) return;
    const timer = window.setTimeout(clearScreenDeleteNotice, 3000);
    return () => window.clearTimeout(timer);
  }, [screenDeleteNotice, clearScreenDeleteNotice]);

  // --- Drag and drop (#79) ---
  //
  // Two mechanisms, per docs/penpot-study.md §4: native HTML5 drag events for
  // palette → canvas insertion, pointer events for reparenting a node already
  // on the canvas. Both resolve the drop to container + index (+ slot) — the
  // constraint model has no coordinates — and both keep the document
  // untouched until the drop commits exactly one mutation.

  // Native listeners, not React synthetic handlers: the adw-* custom
  // elements reparent internal DOM, and events originating there never reach
  // React's delegated listeners (see the selection note in AdwaitaRenderer).
  // Plain DOM bubbling to the canvas root always works.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;

    const handleDragOver = (e: DragEvent) => {
      const { drag, setTarget } = useDndStore.getState();
      if (drag?.kind !== "palette") return;
      e.preventDefault();
      const target = resolveDropTarget(
        useMockupStore.getState().doc, e.target as Element, e.clientX, e.clientY,
        { draggedType: drag.widgetType },
      );
      if (e.dataTransfer) e.dataTransfer.dropEffect = target ? "copy" : "none";
      setTarget(target);
    };

    const handleDragLeave = (e: DragEvent) => {
      if (!el.contains(e.relatedTarget as Node)) {
        useDndStore.getState().setTarget(null);
      }
    };

    const handleDrop = (e: DragEvent) => {
      const { drag, target, endDrag } = useDndStore.getState();
      if (drag?.kind !== "palette") return;
      e.preventDefault();
      // An illegal target shows no indicator and the drop does nothing.
      if (target) {
        const store = useMockupStore.getState();
        const id = store.addChildNode(target.parentId, drag.widgetType, target.slot, target.index);
        if (id) {
          useEditorStore.getState().selectNode(id, target.screenId);
          noteDropQuantise(store.doc, target.parentId, target.screenId);
        }
      }
      endDrag();
    };

    el.addEventListener("dragover", handleDragOver);
    el.addEventListener("dragleave", handleDragLeave);
    el.addEventListener("drop", handleDrop);
    return () => {
      el.removeEventListener("dragover", handleDragOver);
      el.removeEventListener("dragleave", handleDragLeave);
      el.removeEventListener("drop", handleDrop);
    };
  }, []);

  useNodeDrag(canvasRef, spaceDown, isPanningRef, touchGestureActiveRef);
  const marquee = useMarqueeSelect(canvasRef, spaceDown, isPanningRef, touchGestureActiveRef);
  const { resizePreview, handleResizePointerDown } = useScreenResize(zoom);

  // Active Adw.Breakpoints + the property overrides their setters imply, per
  // screen, against the LIVE (preview-during-drag) dimensions. Derived state:
  // the document is never touched.
  const breakpointState = useMemo(() => {
    const state: Record<string, { overrides: Record<string, Partial<AdwNode>>; active: ActiveBreakpoint[] }> = {};
    for (const screen of doc.screens) {
      const preview = resizePreview?.screenId === screen.id ? resizePreview : null;
      const width = preview?.width ?? screen.width;
      const height = preview?.height ?? screen.height;
      state[screen.id] = {
        overrides: breakpointOverrides(screen.rootNode, width, height),
        active: activeBreakpoints(screen.rootNode, width, height),
      };
    }
    return state;
  }, [doc, resizePreview]);

  // Flow-edge geometry: measured from the laid-out screen frames, in the
  // surface's own (pre-transform) coordinates so arrows pan/zoom with it.
  const resizePreviewGeometry = useMemo(
    () => resizePreview && { screenId: resizePreview.screenId, width: resizePreview.width, height: resizePreview.height },
    [resizePreview],
  );
  const flowPaths = useFlowPaths({ surfaceRef, doc, showFlows, geometry: resizePreviewGeometry });

  const {
    phoshScreenId, desktopScreenId, focusedScreenIdx,
    handleFocusScreen, handleFocusPrev, handleFocusNext,
    handleToggleDesktop, handleTogglePhone,
    handlePreviewScreenChange, handleExitDesktop, handleExitPhone,
  } = useScreenFocus({ doc, fitScreenToView, handleZoomFit, panToScreen });

  const activePhoshScreen = doc.screens.find((s) => s.id === phoshScreenId);
  const activeDesktopScreen = doc.screens.find((s) => s.id === desktopScreenId);

  // Memoized screen list for BottomBar — only recomputes when screen ids/titles change,
  // not on every node edit inside a screen.
  const screensKey = doc.screens.map((s) => `${s.id}:${s.title}`).join('|');
  const screensForBottomBar = useMemo(
    () => doc.screens.map((s, i) => ({ id: s.id, title: `${i + 1}: ${s.title}` })),
    [screensKey], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Device-size preset from the bottom bar: one updateScreenProps → one undo.
  const handleApplySizePreset = useCallback((size: { width: number; height: number }) => {
    const screen = useMockupStore.getState().doc.screens[focusedScreenIdx];
    if (screen) useMockupStore.getState().updateScreenProps(screen.id, size);
  }, [focusedScreenIdx]);

  const focusedScreen = doc.screens[Math.min(focusedScreenIdx, doc.screens.length - 1)] ?? null;

  return (
    <div
      ref={canvasRef}
      tabIndex={0}
      className="protota-canvas"

      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onClick={handleCanvasClick}
      onKeyDown={handleCanvasKeyDown}
      style={{
        flex: 1,
        overflow: "hidden",
        position: "relative",
        outline: "none",
        // The canvas owns its touch gestures (two-finger pan, pinch zoom);
        // without this the browser hijacks them for page scroll/zoom. Side
        // panels are separate elements, so their scrolling is unaffected.
        touchAction: "none",
        cursor: isPanning ? "grabbing" : "default",
        backgroundImage: "radial-gradient(circle, rgba(128,128,128,0.25) 1px, transparent 1px)",
        backgroundSize: "20px 20px",
        display: "flex",
        // `safe` falls back to start alignment when the content is wider than
        // the canvas. Plain `center` overflows equally on both sides, putting
        // the left edge outside the clipped region and underneath the sidebar,
        // where it cannot be clicked.
        justifyContent: "safe center",
        alignItems: "flex-start",
      }}
    >
      {/* Full-screen interactive preview (prototype mode): GNOME desktop or
          Phosh phone chrome, rendered as a top-layer portal so all editor
          chrome disappears behind it. Interaction is native — flow-edge
          navigation and ephemeral widget state — see PreviewOverlay. */}
      {activeDesktopScreen && (
        <PreviewOverlay
          mode="desktop"
          screenId={activeDesktopScreen.id}
          onScreenChange={handlePreviewScreenChange}
          onExit={handleExitDesktop}
        />
      )}
      {activePhoshScreen && (
        <PreviewOverlay
          mode="phone"
          screenId={activePhoshScreen.id}
          onScreenChange={handlePreviewScreenChange}
          onExit={handleExitPhone}
        />
      )}

      {/* Bottom Bar — Zoom + Desktop/Phone toggles */}
      <BottomBar
        zoom={zoom}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onZoomFit={handleZoomFit}
        onZoomReset={resetView}
        desktopScreenId={desktopScreenId}
        onToggleDesktop={handleToggleDesktop}
        phoshScreenId={phoshScreenId}
        onTogglePhone={handleTogglePhone}
        screens={screensForBottomBar}
        focusedScreenIdx={focusedScreenIdx}
        canFocusPrev={focusedScreenIdx > 0}
        canFocusNext={focusedScreenIdx < doc.screens.length - 1}
        onFocusPrev={handleFocusPrev}
        onFocusNext={handleFocusNext}
        onSelectScreen={handleFocusScreen}
        screenSize={focusedScreen ? { width: focusedScreen.width, height: focusedScreen.height } : null}
        onApplySizePreset={handleApplySizePreset}
      />

      {/* Drop preview (#79): candidate-container highlight + insertion caret.
          Fixed-positioned, so it lives outside the transformed surface. */}
      <DropIndicator />

      {/* Post-drop spacing quantise offer (#79): transient, one undo step. */}
      <QuantiseHintChip />

      {/* Last-screen deletion refusal (#138): transient visible reason. */}
      {screenDeleteNotice && (
        <div className="protota-screen-delete-notice" data-testid="screen-delete-notice" role="status">
          {screenDeleteNotice}
        </div>
      )}

      {/* Primary-selection badge + "+" chip (#382): canvas-level fixed
          editor chrome, hidden behind the fullscreen preview where all
          editor chrome disappears. */}
      {!activeDesktopScreen && !activePhoshScreen && <SelectionOverlay />}

      {/* Rubber-band marquee (#79): fixed-positioned editor chrome. */}
      {marquee && (
        <div
          className="protota-marquee"
          data-testid="marquee"
          style={{ left: marquee.left, top: marquee.top, width: marquee.width, height: marquee.height }}
        />
      )}

      {/* Transformable Canvas Surface */}
      <div
        ref={surfaceRef}
        className="protota-canvas-surface"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: "50% 0",
          // No transition while a pan, touch gesture, or resize drag is
          // live: the surface must track the pointer/fingers 1:1, not ease
          // towards them.
          transition: isPanning || isTouchGesturing || resizePreview ? "none" : "transform 0.2s ease",
          display: "inline-flex",
          alignItems: "flex-start",
          gap: `${CANVAS_GAP}px`,
          padding: `${CANVAS_PADDING}px`,
          pointerEvents: spaceHeld || isPanning || isTouchGesturing ? "none" : undefined,
          // No max-width: screens keep their real sizes side by side; pan and
          // zoom handle overflow. Positioned so the flow overlay can anchor.
          boxSizing: "border-box",
          position: "relative",
        }}
      >
        {/* Flow edges: navigation connectors between screens (#11). Drawn
            inside the transformed surface so they pan/zoom with the screens. */}
        {flowPaths.length > 0 && (
          <svg
            className="protota-flow-overlay"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", overflow: "visible", zIndex: 5 }}
          >
            <defs>
              <marker id="protota-flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--accent-color, #3584e4)" />
              </marker>
            </defs>
            {flowPaths.map((path) => (
              <path
                key={path.id}
                d={path.d}
                fill="none"
                stroke="var(--accent-color, #3584e4)"
                strokeWidth={2}
                strokeDasharray="6 4"
                markerEnd="url(#protota-flow-arrow)"
                opacity={0.85}
              />
            ))}
          </svg>
        )}
        {doc.screens.map((screen) => {
          const preview = resizePreview?.screenId === screen.id ? resizePreview : null;
          const liveWidth = preview?.width ?? screen.width;
          const liveHeight = preview?.height ?? screen.height;
          const active = breakpointState[screen.id]?.active ?? [];
          const isScreenSelected = screenSelected && selectedScreenId === screen.id;
          return (
          <div
            key={screen.id}
            data-protota-flow-screen={screen.id}
            style={{ display: "flex", flexDirection: "column", alignItems: "flex-start" }}
          >
            <div
              className={`protota-screen-label${isScreenSelected ? " protota-screen-label--selected" : ""}`}
              data-testid={`screen-title-${screen.id}`}
              onClick={(e) => handleScreenTitleClick(e, screen.id)}
              title="Click to select the whole screen"
              style={{ marginBottom: "8px", display: "flex", gap: "8px", alignItems: "center", cursor: "pointer" }}
            >
              {screen.title}
              {active.length > 0 && (
                <span
                  className="protota-breakpoint-chip"
                  data-testid={`breakpoint-active-${screen.id}`}
                  title="Active Adw.Breakpoint — its setters are applied to the render"
                >
                  {active.map((entry) => entry.condition).join(" · ")}
                </span>
              )}
            </div>
            <div
              style={{ position: "relative" }}
              data-testid={`screen-frame-${screen.id}`}
              className={isScreenSelected ? "protota-screen-frame--selected" : undefined}
            >
              <CanvasErrorBoundary resetKey={doc}>
                <AdwaitaRenderer
                  node={screen.rootNode}
                  screenId={screen.id}
                  screenWidth={liveWidth}
                  screenHeight={liveHeight}
                  overrides={breakpointState[screen.id]?.overrides}
                />
              </CanvasErrorBoundary>
              <div
                data-resize-handle="right"
                data-testid={`resize-right-${screen.id}`}
                className="protota-resize-handle protota-resize-handle-right"
                onPointerDown={(e) => handleResizePointerDown(e, screen.id, { x: true, y: false })}
                onClick={(e) => e.stopPropagation()}
              />
              <div
                data-resize-handle="bottom"
                data-testid={`resize-bottom-${screen.id}`}
                className="protota-resize-handle protota-resize-handle-bottom"
                onPointerDown={(e) => handleResizePointerDown(e, screen.id, { x: false, y: true })}
                onClick={(e) => e.stopPropagation()}
              />
              <div
                data-resize-handle="corner"
                data-testid={`resize-corner-${screen.id}`}
                className="protota-resize-handle protota-resize-handle-corner"
                onPointerDown={(e) => handleResizePointerDown(e, screen.id, { x: true, y: true })}
                onClick={(e) => e.stopPropagation()}
              />
              {preview && (
                <div className="protota-resize-size-chip" data-testid={`resize-size-chip-${screen.id}`}>
                  {liveWidth} × {liveHeight}
                </div>
              )}
            </div>
          </div>
          );
        })}
      </div>
    </div>
  );
};
