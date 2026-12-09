/**
 * Bounded structured logger (#579, part of #421).
 *
 * Attributes must be low-cardinality (action names, widget types, error
 * categories). Never pass PII or mockup contents. No exporters, no network.
 * This module intentionally has no React or store imports.
 */

export type EventAttributes = Record<string, string | number | boolean>;

export interface LogEvent {
  name: string;
  attributes: EventAttributes;
  /** Epoch milliseconds when the event was logged. */
  timestamp: number;
}

export const MAX_BUFFERED_EVENTS = 100;

const buffer: LogEvent[] = [];

export function logEvent(name: string, attributes: EventAttributes = {}): void {
  const event: LogEvent = { name, attributes: { ...attributes }, timestamp: Date.now() };
  buffer.push(event);
  if (buffer.length > MAX_BUFFERED_EVENTS) {
    buffer.splice(0, buffer.length - MAX_BUFFERED_EVENTS);
  }
  console.warn('[protota:event]', name, event.attributes);
}

/** Snapshot of the buffered events, oldest first. */
export function getBufferedEvents(): readonly LogEvent[] {
  return buffer.slice();
}

export function clearBufferedEvents(): void {
  buffer.length = 0;
}

export function startTimer(): { elapsed(): number } {
  const start = now();
  return { elapsed: () => Math.max(0, now() - start) };
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
