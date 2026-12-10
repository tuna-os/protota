import { useCallback, useMemo, useState } from "react";

export type DialogName =
  | "shortcuts"
  | "presets"
  | "iconLibrary"
  | "importApp"
  | "writeback"
  | "exportModal"
  | "commandPalette";

export type DialogState = Record<DialogName, boolean>;

const CLOSED: DialogState = {
  shortcuts: false,
  presets: false,
  iconLibrary: false,
  importApp: false,
  writeback: false,
  exportModal: false,
  commandPalette: false,
};

/** Single source of truth for which App-level dialogs are open. */
export function useDialogs() {
  const [open, setOpen] = useState<DialogState>(CLOSED);

  const show = useCallback((name: DialogName) => setOpen((s) => (s[name] ? s : { ...s, [name]: true })), []);
  const hide = useCallback((name: DialogName) => setOpen((s) => (s[name] ? { ...s, [name]: false } : s)), []);
  const toggle = useCallback((name: DialogName) => setOpen((s) => ({ ...s, [name]: !s[name] })), []);

  return useMemo(() => ({ open, show, hide, toggle }), [open, show, hide, toggle]);
}
