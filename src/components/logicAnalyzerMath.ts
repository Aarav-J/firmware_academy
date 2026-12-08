import type { TraceEvent } from '../contracts';
import { measurePin } from '../trace';

export type PinEvent = Extract<TraceEvent, { type: 'pin' }>;
export type TimeWindow = { start: number; span: number };
export const MIN_WINDOW_US = 10_000;
export const MAX_WINDOW_US = 10_000_000;
export const FIT_WINDOW_US = 2_000_000;

export function clampWindow(span: number): number {
  return Math.max(MIN_WINDOW_US, Math.min(MAX_WINDOW_US, span));
}

export function zoomWindow(window: TimeWindow, factor: number, pivot = 0.5): TimeWindow {
  const span = clampWindow(window.span * factor);
  const ratio = Math.max(0, Math.min(1, pivot));
  return { start: Math.max(0, window.start + (window.span - span) * ratio), span };
}

/** Build once per sampled buffer, not once per channel or pointer movement. */
export function indexTransitions(events: TraceEvent[]): Map<number, PinEvent[]> {
  const pins = new Map<number, PinEvent[]>();
  for (const event of events) {
    if (event.type !== 'pin') continue;
    let pin = pins.get(event.pin);
    if (!pin) pins.set(event.pin, pin = []);
    if (!pin.length || pin[pin.length - 1].level !== event.level) pin.push(event);
  }
  return pins;
}

/** First event at or after time. Trace buffers arrive in simulation-time order. */
export function lowerBound(events: PinEvent[], time: number): number {
  let low = 0;
  let high = events.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (events[middle].timeUs < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function snapToTransition(time: number, events: PinEvent[], tolerance: number, bypass = false): number {
  if (bypass) return time;
  const index = lowerBound(events, time);
  let nearest = time;
  let distance = tolerance;
  for (const candidate of [events[index - 1], events[index]]) {
    if (candidate && Math.abs(candidate.timeUs - time) <= distance) {
      nearest = candidate.timeUs;
      distance = Math.abs(candidate.timeUs - time);
    }
  }
  return nearest;
}

export function cursorMeasurement(a: number | null, b: number | null) {
  if (a === null || b === null) return null;
  const deltaUs = Math.abs(b - a);
  return { deltaUs, frequency: deltaUs > 0 ? 1_000_000 / deltaUs : null };
}

export function measureWindow(events: PinEvent[], start: number, end: number) {
  const first = lowerBound(events, start);
  let last = lowerBound(events, end);
  if (events[last]?.timeUs === end) last++;
  const measurement = measurePin(events.slice(first, last), events[0]?.pin ?? -1);
  return measurement ? { ...measurement, periodUs: 1_000_000 / measurement.frequency } : null;
}

/** At most four transitions per screen pixel. Keep the first and last state and
 * both extremes within a bucket so narrow pulses remain visible, not averaged away. */
export function sampledDigitalPath(events: PinEvent[], start: number, end: number, width: number, high: number, low: number): string {
  if (end <= start || !events.length) return '';
  const first = lowerBound(events, start);
  const baseline = events[first]?.timeUs === start ? events[first] : events[first - 1];
  let path = baseline ? `M 0 ${baseline.level ? high : low}` : '';
  let index = first;
  while (index < events.length && events[index].timeUs <= start) index++;
  while (index < events.length && events[index].timeUs <= end) {
    const begin = index;
    const pixel = Math.floor((events[index].timeUs - start) / (end - start) * width);
    let firstHigh = -1;
    let firstLow = -1;
    while (index < events.length && events[index].timeUs <= end && Math.floor((events[index].timeUs - start) / (end - start) * width) === pixel) {
      if (events[index].level && firstHigh < 0) firstHigh = index;
      if (!events[index].level && firstLow < 0) firstLow = index;
      index++;
    }
    const selected = [...new Set([begin, firstHigh, firstLow, index - 1])].filter(i => i >= 0).sort((a, b) => a - b);
    for (const i of selected) {
      const event = events[i];
      const x = ((event.timeUs - start) / (end - start) * width).toFixed(2);
      const y = event.level ? high : low;
      path += path ? ` H ${x} V ${y}` : `M ${x} ${y}`;
    }
  }
  return path ? `${path} H ${width}` : '';
}

export function formatTime(us: number): string {
  if (Math.abs(us) >= 1_000_000) return `${(us / 1_000_000).toFixed(3)} s`;
  if (Math.abs(us) >= 1_000) return `${(us / 1_000).toFixed(2)} ms`;
  return `${us.toFixed(1)} µs`;
}

export function formatFrequency(hz: number): string {
  return hz >= 1_000 ? `${(hz / 1_000).toFixed(2)} kHz` : `${hz.toFixed(2)} Hz`;
}
