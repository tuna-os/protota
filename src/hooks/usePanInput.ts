import type React from "react";
import { useState, useRef, useCallback, useEffect, type RefObject } from "react";

/** Middle-mouse / Space+drag panning. Exposes the refs the other pointer
 *  gestures check so they stand down while a pan is live. */
export function usePanInput(
  canvasRef: RefObject<HTMLDivElement | null>,
  pan: { x: number; y: number },
  setPan: (p: { x: number; y: number }) => void,
  selectNode: (id: string | null) => void,
) {
  const [isPanning, setIsPanning] = useState(false);
  const isPanningRef = useRef(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const startPan = useRef({ x: 0, y: 0 });
  const spaceDown = useRef(false);

  // --- Mouse handlers (stable callbacks with honest deps) ---

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button === 1 || spaceDown.current) {
      e.preventDefault();
      isPanningRef.current = true;
      setIsPanning(true);
      startPan.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
    }
  }, [pan]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (isPanningRef.current) {
      setPan({ x: e.clientX - startPan.current.x, y: e.clientY - startPan.current.y });
    }
  }, [isPanningRef, setPan]);

  const handleMouseUp = useCallback(() => {
    isPanningRef.current = false;
    setIsPanning(false);
  }, []);

  // --- Keyboard: Escape + Space (pan mode) ---

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        selectNode(null);
      }
      if (e.code === "Space") {
        if (!canvasRef.current?.contains(e.target as Node)) return;
        e.preventDefault();
        spaceDown.current = true;
        setSpaceHeld(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        if (!canvasRef.current?.contains(e.target as Node)) return;
        spaceDown.current = false;
        setSpaceHeld(false);
        isPanningRef.current = false;
        setIsPanning(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [canvasRef, selectNode]);

  return { isPanning, spaceHeld, spaceDown, isPanningRef, handleMouseDown, handleMouseMove, handleMouseUp };
}
