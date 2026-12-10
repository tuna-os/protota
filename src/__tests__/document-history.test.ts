import { describe, expect, it, vi } from 'vitest';
import type { MockupDocument } from '../types/mockup';
import {
  MAX_HISTORY,
  commitSnapshot,
  createTransactionScope,
  initialHistory,
  stepHistory,
} from '../store/documentHistory';

const doc = (n: number) => ({ n }) as unknown as MockupDocument;

describe('document history', () => {
  it('caps snapshots at 50, evicting the oldest', () => {
    let state = initialHistory(doc(0));
    for (let i = 1; i <= 60; i++) state = commitSnapshot(state, doc(i));
    expect(MAX_HISTORY).toBe(50);
    expect(state.history).toHaveLength(50);
    expect(state.historyIndex).toBe(49);
    expect(state.history[0]).toEqual(doc(11));
  });

  it('truncates redo after a new edit', () => {
    let state = initialHistory(doc(0));
    state = commitSnapshot(commitSnapshot(state, doc(1)), doc(2));
    const back = stepHistory(stepHistory(state, -1)!, -1)!;
    expect(back.doc).toEqual(doc(0));
    state = commitSnapshot(back, doc(9));
    expect(state.history).toEqual([doc(0), doc(9)]);
    expect(stepHistory(state, 1)).toBeNull();
  });

  it('refuses to step past either end', () => {
    const state = initialHistory(doc(0));
    expect(stepHistory(state, -1)).toBeNull();
    expect(stepHistory(state, 1)).toBeNull();
  });
});

describe('transaction scope', () => {
  const setup = () => {
    let current = doc(0);
    const commit = vi.fn();
    const scope = createTransactionScope();
    return {
      scope, commit,
      set: (d: MockupDocument) => { current = d; },
      run: (fn: () => void) => scope.run(fn, () => current, commit),
    };
  };

  it('commits nothing for an empty transaction', () => {
    const t = setup();
    t.run(() => {});
    expect(t.commit).not.toHaveBeenCalled();
  });

  it('nested transactions commit once, on the outermost', () => {
    const t = setup();
    t.run(() => {
      t.set(doc(1));
      t.run(() => t.set(doc(2)));
      expect(t.commit).not.toHaveBeenCalled();
      expect(t.scope.active).toBe(true);
    });
    expect(t.commit).toHaveBeenCalledTimes(1);
    expect(t.commit).toHaveBeenCalledWith(doc(2));
    expect(t.scope.active).toBe(false);
  });

  it('commits partial mutations and rethrows when fn throws', () => {
    const t = setup();
    expect(() => t.run(() => { t.set(doc(1)); throw new Error('boom'); })).toThrow('boom');
    expect(t.commit).toHaveBeenCalledTimes(1);
    expect(t.scope.active).toBe(false);
  });

  it('suspend blocks snapshots without committing', () => {
    const t = setup();
    expect(t.scope.suspend(() => t.scope.active)).toBe(true);
    expect(t.scope.active).toBe(false);
    expect(t.commit).not.toHaveBeenCalled();
  });
});
