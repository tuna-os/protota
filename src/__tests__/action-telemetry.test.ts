import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearBufferedEvents, getBufferedEvents } from '../observability/logger';
import { runDiagnostics } from '../diagnostics/engine';
import { importDocumentFile } from '../utils/exportImport';
import { loadPresetDocument } from '../utils/presetCatalog';
import type { MockupDocument } from '../types/mockup';

const events = (name: string) => getBufferedEvents().filter((e) => e.name === name);
const keys = (name: string) => Object.keys(events(name)[0].attributes).sort();

describe('user-action telemetry (#580)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    clearBufferedEvents();
  });

  it('diagnostics.run emits once with documented attributes', () => {
    const doc = { screens: [], edges: [] } as unknown as MockupDocument;
    runDiagnostics(doc);
    expect(events('diagnostics.run')).toHaveLength(1);
    expect(keys('diagnostics.run')).toEqual(['duration_ms', 'issue_count', 'rule_count']);
  });

  it('blueprint.import emits on success and failure', async () => {
    const file = new File(['using Gtk 4.0;\nwidget Gtk.Button {}'], 'x.blp');
    await importDocumentFile(file);
    expect(events('blueprint.import')).toHaveLength(1);
    expect(keys('blueprint.import')).toEqual(['duration_ms', 'error_category', 'widget_count']);
    expect(events('blueprint.import')[0].attributes.error_category).toBe('none');
  });

  it('preset.load emits catalog id only', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ document: { screens: [{ id: 's' }], edges: [] } }),
      { headers: { 'content-type': 'application/json' } },
    )));
    try {
      await loadPresetDocument('amberol');
    } finally {
      vi.unstubAllGlobals();
    }
    expect(events('preset.load')).toHaveLength(1);
    expect(keys('preset.load')).toEqual(['load_time_ms', 'preset_name']);
    expect(events('preset.load')[0].attributes.preset_name).toBe('amberol');
  });
});

describe('screenshot and file export telemetry (#580)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    clearBufferedEvents();
  });

  it('screenshot.capture emits canvas size', async () => {
    vi.resetModules();
    vi.doMock('html2canvas', () => ({
      default: async () => ({ width: 800, height: 600, toBlob: (cb: (b: Blob) => void) => cb(new Blob(['x'])) }),
    }));
    vi.stubGlobal('document', { querySelector: () => ({}) });
    try {
      const { renderScreenToPng } = await import('../utils/pngExport');
      const { getBufferedEvents: events2 } = await import('../observability/logger');
      await renderScreenToPng();
      const found = events2().filter((e) => e.name === 'screenshot.capture');
      expect(found).toHaveLength(1);
      expect(Object.keys(found[0].attributes).sort()).toEqual(['duration_ms', 'height', 'width']);
    } finally {
      vi.unstubAllGlobals();
      vi.doUnmock('html2canvas');
    }
  });
});
