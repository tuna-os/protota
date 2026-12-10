import { useState, useRef, useCallback, useEffect, useEffectEvent } from "react";
import { useMockupStore } from "../store/mockupStore";
import type { MockupDocument } from "../types/mockup";

interface ScreenFocusDeps {
  doc: MockupDocument;
  fitScreenToView: (idx: number) => void;
  handleZoomFit: () => void;
  panToScreen: (idx: number) => void;
}

/** Which screen the canvas is focused on, plus the desktop/phone preview
 *  mode that follows it. */
export function useScreenFocus({ doc, fitScreenToView, handleZoomFit, panToScreen }: ScreenFocusDeps) {
  // Screen focus state. The gesture/focus handlers below are effect events,
  // so they always read the latest state without re-subscribing listeners.
  const [phoshScreenId, setPhoshScreenId] = useState<string | null>(null);
  const [desktopScreenId, setDesktopScreenId] = useState<string | null>(null);
  const [focusedScreenIdx, setFocusedScreenIdx] = useState(0);

  // --- Initial view ---
  //
  // One effect, one decision: every document opens in Fit All Screens mode —
  // the same math as the bottom bar's Fit button — instead of 100% with the
  // surface pinned to the top-left. Runs once per loaded document (doc.id),
  // not on every edit, so the user's zoom is never clobbered mid-session.
  // (An earlier iteration resetView()d on desktop and fit only the primary
  // screen on mobile, with two racing mount effects; the single fit-all
  // call subsumes both.)
  const initialFitDocId = useRef<string | null>(null);
  // Refit the focused screen on narrow-viewport resizes; an effect event so
  // the subscribed listener below never goes stale.
  const fitFocusedScreen = useEffectEvent(() => {
    fitScreenToView(focusedScreenIdx);
  });
  useEffect(() => {
    if (initialFitDocId.current !== doc.id) {
      initialFitDocId.current = doc.id;
      if (useMockupStore.getState().doc.screens.length > 0) handleZoomFit();
    }
    const onResize = () => {
      if (window.innerWidth <= 768) fitFocusedScreen();
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [doc.id, handleZoomFit]);

  // A newly added screen gets framed and focused; removals and reorders
  // leave view and focus alone.
  const prevScreenIdsRef = useRef(doc.screens.map((s) => s.id));
  useEffect(() => {
    const prevIds = prevScreenIdsRef.current;
    const nextIds = doc.screens.map((s) => s.id);
    prevScreenIdsRef.current = nextIds;
    if (nextIds.length <= prevIds.length) return;
    const newIdx = nextIds.findIndex((id) => !prevIds.includes(id));
    if (newIdx >= 0) {
      setFocusedScreenIdx(newIdx);
      fitScreenToView(newIdx);
    }
  }, [doc.screens, fitScreenToView]);

  // Clamp focusedScreenIdx when screens shrink (e.g. deletion): syncing
  // document shape to local focus state, one intentional cascade per shrink.
  /* eslint-disable react/set-state-in-effect */
  useEffect(() => {
    if (doc.screens.length > 0 && focusedScreenIdx >= doc.screens.length) {
      setFocusedScreenIdx(doc.screens.length - 1);
    }
  }, [doc.screens.length, focusedScreenIdx]);
  /* eslint-enable react/set-state-in-effect */

  const handleFocusScreen = useCallback((idx: number) => {
    const screens = useMockupStore.getState().doc.screens;
    if (screens.length === 0) return;
    if (idx < 0 || idx >= screens.length) return;
    setFocusedScreenIdx(idx);

    if (desktopScreenId !== null) {
      setDesktopScreenId(screens[idx].id);
    } else if (phoshScreenId !== null) {
      setPhoshScreenId(screens[idx].id);
    } else {
      panToScreen(idx);
    }
  }, [desktopScreenId, phoshScreenId, panToScreen]);

  const handleFocusPrev = useCallback(() => {
    handleFocusScreen(focusedScreenIdx - 1);
  }, [handleFocusScreen, focusedScreenIdx]);

  const handleFocusNext = useCallback(() => {
    handleFocusScreen(focusedScreenIdx + 1);
  }, [handleFocusScreen, focusedScreenIdx]);

  // --- Stable Desktop/Phosh toggle callbacks ---

  const handleToggleDesktop = useCallback(() => {
    setDesktopScreenId((prev) => {
      if (prev) return null;
      setPhoshScreenId(null);
      return useMockupStore.getState().doc.screens[focusedScreenIdx]?.id || null;
    });
  }, [focusedScreenIdx]);

  const handleTogglePhone = useCallback(() => {
    setPhoshScreenId((prev) => {
      if (prev) return null;
      setDesktopScreenId(null);
      return useMockupStore.getState().doc.screens[focusedScreenIdx]?.id || null;
    });
  }, [focusedScreenIdx]);

  // --- Preview overlay callbacks ---

  // Screen changes from inside the preview (flow navigation, back, jump
  // picker) land here: whichever mode is live follows, and the canvas focus
  // index tracks it so exiting preview leaves the editor on the same screen.
  const handlePreviewScreenChange = useCallback((screenId: string) => {
    const idx = useMockupStore.getState().doc.screens.findIndex((s) => s.id === screenId);
    if (idx >= 0) setFocusedScreenIdx(idx);
    if (desktopScreenId !== null) setDesktopScreenId(screenId);
    else if (phoshScreenId !== null) setPhoshScreenId(screenId);
  }, [desktopScreenId, phoshScreenId]);

  const handleExitDesktop = useCallback(() => setDesktopScreenId(null), []);
  const handleExitPhone = useCallback(() => setPhoshScreenId(null), []);

  return {
    phoshScreenId, desktopScreenId, focusedScreenIdx,
    handleFocusScreen, handleFocusPrev, handleFocusNext,
    handleToggleDesktop, handleTogglePhone,
    handlePreviewScreenChange, handleExitDesktop, handleExitPhone,
  };
}
