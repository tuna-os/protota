import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_BUFFERED_EVENTS,
  clearBufferedEvents,
  getBufferedEvents,
  logEvent,
  startTimer,
} from '../observability/logger';

/** Bounded structured logger (#579). */
describe('observability logger', () => {
  beforeEach(() => {
    clearBufferedEvents();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('caps the buffer at 100 events, dropping the oldest', () => {
    for (let i = 0; i < 150; i++) logEvent('tick', { i });
    const events = getBufferedEvents();
    expect(MAX_BUFFERED_EVENTS).toBe(100);
    expect(events).toHaveLength(100);
    expect(events[0].attributes.i).toBe(50);
    expect(events[99].attributes.i).toBe(149);
  });

  it('passes attributes through and writes to console.warn', () => {
    logEvent('widget.add', { type: 'AdwHeaderBar', count: 2, ok: true });
    const [event] = getBufferedEvents();
    expect(event.name).toBe('widget.add');
    expect(event.attributes).toEqual({ type: 'AdwHeaderBar', count: 2, ok: true });
    expect(console.warn).toHaveBeenCalledTimes(1);
  });

  it('copies attributes so later mutation does not alter the buffer', () => {
    const attrs = { a: 1 };
    logEvent('x', attrs);
    attrs.a = 2;
    expect(getBufferedEvents()[0].attributes.a).toBe(1);
  });

  it('startTimer returns non-negative elapsed ms', () => {
    const timer = startTimer();
    const first = timer.elapsed();
    expect(first).toBeGreaterThanOrEqual(0);
    expect(timer.elapsed()).toBeGreaterThanOrEqual(first);
  });
});
