import type { TraceEvent } from '../contracts';
import { measurePin } from '../trace';

type PinEdge = Extract<TraceEvent, { type: 'pin' }>;
const ms = (us: number) => (us / 1000).toFixed(1);
const seconds = (us: number) => (us / 1_000_000).toFixed(2);
const levelName = (level: number | undefined) => level === 1 ? 'HIGH' : level === 0 ? 'LOW' : 'unknown';

export function steadyHighReason(pin: number, edges: PinEdge[], level: number, timeUs: number): string {
  const last = edges.at(-1);
  if (!edges.some(edge => edge.level === 1) && level !== 1) return `D${pin} never went HIGH during the captured window (${edges.length} transitions observed).`;
  if (level !== 1) return `D${pin} is ${levelName(level)}; last transition was at t=${seconds(last?.timeUs ?? 0)} s. Expected HIGH for at least 1000 ms.`;
  return `D${pin} is HIGH; observed hold ${last?.level === 1 ? ms(Math.max(0, timeUs - last.timeUs)) : '0.0'} ms. Expected at least 1000 ms of captured HIGH evidence.`;
}

export function delayedLowReason(pin: number, startup: PinEdge[], level: number, timeUs: number): string {
  const rises = startup.filter(edge => edge.level === 1);
  const rise = rises[0];
  const fall = rise && startup.find(edge => edge.level === 0 && edge.timeUs > rise.timeUs);
  return `D${pin}: ${rises.length} startup HIGH edge(s)${rise ? `, first at t=${seconds(rise.timeUs)} s (expected before 0.10 s)` : ''}. ${fall && rise ? `HIGH lasted ${ms(fall.timeUs - rise.timeUs)} ms` : 'No complete HIGH-to-LOW interval captured'}; expected 1000 ms (±5%). Current level ${levelName(level)}${fall ? `, ${ms(timeUs - fall.timeUs)} ms since the first fall` : ''}; require at least 1000 ms remaining LOW and no repeat flash.`;
}

export function timedBlinkReason(pin: number, edges: PinEdge[], timeUs: number, highUs: number, lowUs: number): string {
  const measured = measurePin(edges, pin);
  const intervals = edges.slice(0, -1).map((edge, index) => ({ edge, end: edges[index + 1], duration: edges[index + 1].timeUs - edge.timeUs }));
  const firstHigh = intervals.findIndex(interval => interval.edge.level === 1);
  const cycles = firstHigh < 0 ? [] : intervals.slice(firstHigh);
  const outliers = cycles.filter(({ edge, duration }) => Math.abs(duration - (edge.level ? highUs : lowUs)) > (edge.level ? highUs : lowUs) * 0.05);
  const latest = edges.at(-1);
  const target = `Expected ${(1_000_000 / (highUs + lowUs)).toFixed(2)} Hz on D${pin}: ${ms(highUs)} ms HIGH / ${ms(lowUs)} ms LOW (±5%).`;
  const actual = measured ? `Measured ${measured.frequency.toFixed(2)} Hz (period ${ms(1_000_000 / measured.frequency)} ms).` : `Only ${edges.filter(edge => edge.level === 1).length} HIGH edge(s); need at least 2 complete cycles.`;
  const jitter = outliers.length ? ` Out-of-tolerance intervals: ${outliers.slice(0, 3).map(({ edge, end, duration }) => `${levelName(edge.level)} ${ms(duration)} ms ending at t=${seconds(end.timeUs)} s`).join('; ')}. Check for blocking delay() or extra work in loop().` : ` Captured ${cycles.length} complete HIGH/LOW intervals (need at least 4)${latest ? `; current ${levelName(latest.level)} interval is ${ms(Math.max(0, timeUs - latest.timeUs))} ms` : ''}.`;
  return `${target} ${actual}${jitter}`;
}

/** Measure the first eligible output edge after each input, not just successful responses. */
export function inputResponseReason(pin: number, source: PinEdge[], outputs: PinEdge[], limitUs: number, minimum: number, mirror = false): string {
  const responses = source.map(input => ({ input, output: outputs.find(output => output.timeUs >= input.timeUs && (!mirror || output.level === 1 - input.level)) }));
  const missed = responses.find(({ input, output }) => !output || output.timeUs - input.timeUs > limitUs);
  if (missed) {
    const { input, output } = missed;
    return `D2 ${input.level === 0 ? 'press' : 'release'} observed at t=${seconds(input.timeUs)} s, but D${pin} did not ${mirror ? `go ${levelName(1 - input.level)}` : 'toggle'} within ${ms(limitUs)} ms (${output ? `saw ${ms(output.timeUs - input.timeUs)} ms` : 'no matching output edge captured'}). Observed ${source.length} input event(s); require at least ${minimum}.`;
  }
  return `Observed ${source.length} D2 ${mirror ? 'transition(s)' : 'press(es)'} and ${responses.filter(item => item.output).length} D${pin} responses within ${ms(limitUs)} ms; require at least ${minimum} input events before checking.`;
}

export function stateSequenceReason(pin: number, durationsUs: number[], expectedUs: number): string {
  return `D${pin}: ${durationsUs.length} complete active window(s), durations ${durationsUs.length ? durationsUs.slice(0, 4).map(ms).join(', ') + (durationsUs.length > 4 ? ` (+${durationsUs.length - 4} more)` : '') : 'none'} ms. Expected at least 2 windows of ${ms(expectedUs)} ms each (±5%); ignore presses while active.`;
}

export function serialCommandReason(pin: number, command: string | undefined, level: number): string {
  return `Last Serial command: ${command ? JSON.stringify(command) : 'none received'}; D${pin} is ${levelName(level)}. Expected '1' → HIGH or '0' → LOW. Send one of these commands before checking.`;
}

export function serialEvidenceReason(protocol: 'I2C' | 'SPI', text: string, expectedHex: string, reportsFailure?: boolean, reportsLastGood?: boolean): string {
  const excerpt = text.trim().replace(/\s+/g, ' ').slice(-100);
  const evidence = `Observed ${text.length} Serial characters${excerpt ? `; latest: ${JSON.stringify(excerpt)}` : ''}.`;
  return reportsFailure === undefined
    ? `${protocol} identification: expected 0x${expectedHex} in Serial output. ${evidence}`
    : `${protocol} failure check: failure report ${reportsFailure ? 'present' : 'missing'}; last valid reading (0x${expectedHex}) ${reportsLastGood ? 'present' : 'missing'}. ${evidence}`;
}
