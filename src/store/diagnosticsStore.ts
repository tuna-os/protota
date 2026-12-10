import { create } from 'zustand';
import type { MockupDocument } from '../types/mockup';
import type { Diagnostic, DiagnosticTier } from '../diagnostics/types';
import { instanceKey } from '../diagnostics/types';
import { runDiagnostics } from '../diagnostics/engine';
import { runRoundTripCheck } from '../diagnostics/blueprintSource';
import { loadIgnores, saveIgnores } from './persistence';

/**
 * DiagnosticsStore owns the lint report and its panel state (#446, part of #360).
 * It does not persist with the document and does not participate in undo/redo:
 * the report is derived from the document, so mockupStore pushes each document
 * it commits into `relint`/`clearExportCheck`. This store never reads the
 * document itself, which keeps the import one-way (mockupStore -> here).
 */
export interface DiagnosticsState {
  /** Diagnostics (#95) — renames lintEnabled/violations/toggleLint. */
  diagnosticsEnabled: boolean;
  diagnostics: Diagnostic[];
  /** BLP-E001 round-trip results, refreshed at export and cleared on edit. */
  exportCheck: Diagnostic[];
  /**
   * Live Blueprint syntax tier (BLP-L001, ADR 0001 Part 3 item 2): opt-in
   * per session — enabling it lazily loads a ~14 MB Pyodide runtime in a
   * worker, so it must never default on. Results come from
   * useLiveBlueprint, which only runs while the Diagnostics panel exists.
   */
  liveBlueprintEnabled: boolean;
  liveBlueprintStatus: 'off' | 'loading' | 'ready' | 'error';
  liveBlueprintError: string | null;
  liveBlueprintDiagnostics: Diagnostic[];
  /** Panel tier chips; filtering happens at selection time, not in the engine. */
  tierFilters: Record<DiagnosticTier, boolean>;
  /** Rule ids disabled globally (persisted). */
  ignoredRules: string[];
  /** `${ruleId}:${nodeId}` dismissals (persisted). */
  ignoredInstances: string[];

  /** Turn the report on (linting `doc`) or off. */
  toggleDiagnostics: (doc: MockupDocument) => void;
  setTierFilter: (tier: DiagnosticTier, on: boolean) => void;
  ignoreRule: (ruleId: string) => void;
  ignoreInstance: (ruleId: string, nodeId: string) => void;
  /** Re-enable all rules and un-dismiss all instances. */
  clearIgnores: () => void;
  /** Export round-trip check (BLP-E001) of `doc`; returns the diagnostics it stored. */
  runExportCheck: (doc: MockupDocument) => Diagnostic[];
  /** Opt in/out of the live browser syntax check (BLP-L001). */
  toggleLiveBlueprint: () => void;
  /** Status/result updates from the useLiveBlueprint driver. */
  setLiveBlueprintState: (partial: Partial<Pick<DiagnosticsState,
    'liveBlueprintStatus' | 'liveBlueprintError' | 'liveBlueprintDiagnostics'>>) => void;
  /** The document on screen changed (edit, undo, redo): relint it when enabled. */
  relint: (doc: MockupDocument) => void;
  /** An edit landed: round-trip results describe the document at export time. */
  clearExportCheck: () => void;
}

export const useDiagnosticsStore = create<DiagnosticsState>((set, get) => ({
  diagnosticsEnabled: true,
  diagnostics: [],
  exportCheck: [],
  liveBlueprintEnabled: false,
  liveBlueprintStatus: 'off',
  liveBlueprintError: null,
  liveBlueprintDiagnostics: [],
  tierFilters: { error: true, warning: true, suggestion: true },
  ...(() => { const ignores = loadIgnores(); return { ignoredRules: ignores.rules, ignoredInstances: ignores.instances }; })(),

  toggleDiagnostics: (doc) => {
    const nextEnabled = !get().diagnosticsEnabled;
    set({
      diagnosticsEnabled: nextEnabled,
      diagnostics: nextEnabled ? runDiagnostics(doc) : [],
      // Live results describe the panel that is going away; drop them so
      // the badge never counts stale BLP-L001s. Opt-in survives (the
      // worker stays warm and resumes when diagnostics come back).
      ...(nextEnabled ? {} : { exportCheck: [], liveBlueprintDiagnostics: [], liveBlueprintStatus: 'off' as const }),
    });
  },

  setTierFilter: (tier, on) =>
    set({ tierFilters: { ...get().tierFilters, [tier]: on } }),

  ignoreRule: (ruleId) => {
    const ignoredRules = [...new Set([...get().ignoredRules, ruleId])];
    saveIgnores({ rules: ignoredRules, instances: get().ignoredInstances });
    set({ ignoredRules });
  },

  ignoreInstance: (ruleId, nodeId) => {
    const ignoredInstances = [...new Set([...get().ignoredInstances, instanceKey(ruleId, nodeId)])];
    saveIgnores({ rules: get().ignoredRules, instances: ignoredInstances });
    set({ ignoredInstances });
  },

  clearIgnores: () => {
    saveIgnores({ rules: [], instances: [] });
    set({ ignoredRules: [], ignoredInstances: [] });
  },

  runExportCheck: (doc) => {
    const exportCheck = runRoundTripCheck(doc);
    set({ exportCheck });
    return exportCheck;
  },

  toggleLiveBlueprint: () => {
    const liveBlueprintEnabled = !get().liveBlueprintEnabled;
    // The worker itself survives a toggle (liveBlueprintClient singleton),
    // so re-enabling never re-downloads the runtime.
    set(liveBlueprintEnabled
      ? { liveBlueprintEnabled }
      : {
          liveBlueprintEnabled,
          liveBlueprintStatus: 'off',
          liveBlueprintError: null,
          liveBlueprintDiagnostics: [],
        });
  },

  setLiveBlueprintState: (partial) => set(partial),

  relint: (doc) => {
    if (get().diagnosticsEnabled) set({ diagnostics: runDiagnostics(doc) });
  },

  clearExportCheck: () => {
    if (get().exportCheck.length) set({ exportCheck: [] });
  },
}));
