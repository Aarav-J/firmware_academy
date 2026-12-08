import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TraceEvent } from '../../contracts';
import { measurePin } from '../../trace';
import { LogicAnalyzer } from '../LogicAnalyzer';
import {
  MAX_WINDOW_US, MIN_WINDOW_US, cursorMeasurement, indexTransitions, measureWindow,
  sampledDigitalPath, snapToTransition, zoomWindow,
} from '../logicAnalyzerMath';

const channels = [{ pin: 25, label: 'GP25', description: 'LED' }];
const events: TraceEvent[] = [
  { type: 'pin', pin: 25, timeUs: 0, level: 0 },
  { type: 'pin', pin: 25, timeUs: 100_000, level: 1 },
  { type: 'pin', pin: 25, timeUs: 150_000, level: 0 },
  { type: 'pin', pin: 25, timeUs: 300_000, level: 1 },
  { type: 'pin', pin: 25, timeUs: 350_000, level: 0 },
  { type: 'pin', pin: 25, timeUs: 500_000, level: 1 },
  { type: 'pin', pin: 25, timeUs: 550_000, level: 0 },
  { type: 'pin', pin: 25, timeUs: 700_000, level: 1 },
];
const transitions = indexTransitions(events).get(25)!;

beforeEach(() => {
  // jsdom does not ship PointerEvent; preserve pointer coordinates for drag tests.
  vi.stubGlobal('PointerEvent', MouseEvent);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function waveform() {
  const plot = screen.getByRole('group', { name: 'Signal waveform' });
  vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 74, width: 640, height: 74, toJSON: () => ({}) });
  return plot;
}
function advanceSample() {
  act(() => vi.advanceTimersByTime(100));
}

describe('analyzer measurement math', () => {
  it('computes cursor Δt and reciprocal frequency for the synthetic edges', () => {
    expect(cursorMeasurement(transitions[1].timeUs, transitions[3].timeUs)).toEqual({ deltaUs: 200_000, frequency: 5 });
    expect(cursorMeasurement(300_000, 100_000)).toEqual({ deltaUs: 200_000, frequency: 5 });
    expect(cursorMeasurement(0, 0)).toEqual({ deltaUs: 0, frequency: null });
    expect(cursorMeasurement(null, 0)).toBeNull();
  });

  it('matches measurePin period/frequency/duty on the identical selected window', () => {
    const start = 100_000;
    const end = 500_000;
    const reference = measurePin(events.filter(event => event.timeUs >= start && event.timeUs <= end), 25)!;
    expect(measureWindow(transitions, start, end)).toEqual({ ...reference, periodUs: 1_000_000 / reference.frequency });
    expect(reference).toEqual({ frequency: 5, duty: 25 });
    expect(measureWindow(transitions, 200_000, 400_000)).toBeNull();
  });

  it('clamps zoom to 10 ms–10 s and keeps the cursor pivot stationary', () => {
    expect(zoomWindow({ start: 1_000_000, span: 2_000_000 }, 0.5, 0.25)).toEqual({ start: 1_250_000, span: 1_000_000 });
    expect(zoomWindow({ start: 0, span: 20_000 }, 0.00001).span).toBe(MIN_WINDOW_US);
    expect(zoomWindow({ start: 0, span: 2_000_000 }, 100).span).toBe(MAX_WINDOW_US);
    expect(zoomWindow({ start: 0, span: 2_000_000 }, 2).start).toBe(0);
  });

  it('snaps to the nearest transition within tolerance unless Alt bypasses it', () => {
    expect(snapToTransition(103_000, transitions, 5_000)).toBe(100_000);
    expect(snapToTransition(97_000, transitions, 5_000)).toBe(100_000);
    expect(snapToTransition(105_000, transitions, 5_000)).toBe(100_000);
    expect(snapToTransition(110_000, transitions, 5_000)).toBe(110_000);
    expect(snapToTransition(103_000, transitions, 5_000, true)).toBe(103_000);
    expect(snapToTransition(10, [], 5_000)).toBe(10);
  });

  it('bounds path complexity to screen resolution and retains narrow pulses', () => {
    const dense: TraceEvent[] = Array.from({ length: 100_000 }, (_, i) => ({ type: 'pin', pin: 25, timeUs: i, level: i % 2 ? 1 : 0 }));
    const path = sampledDigitalPath(indexTransitions(dense).get(25)!, 0, 100_000, 100, 10, 36);
    expect((path.match(/ V /g) ?? []).length).toBeLessThanOrEqual(401);
    expect(path).toContain('V 10');
    expect(path).toContain('V 36');
    expect(sampledDigitalPath(transitions, 200_000, 250_000, 100, 10, 36)).toBe('M 0 36 H 100');
  });
});

describe('LogicAnalyzer interactions', () => {
  it('drops keyboard cursors at hover edges and displays measured delta and channel readings', () => {
    render(<LogicAnalyzer events={events} timeUs={2_000_000} channels={channels} />);
    const plot = waveform();
    // Mouse hover shares the pointer path; keyboard placement uses its last position.
    fireEvent.pointerMove(plot, { clientX: 32, clientY: 40 });
    fireEvent.keyDown(plot, { key: '1' });
    fireEvent.pointerMove(plot, { clientX: 96, clientY: 40 });
    fireEvent.keyDown(plot, { key: '2' });
    expect(screen.getByLabelText('Cursor delta').textContent).toBe('Δt 200.00 ms');
    expect(screen.getByLabelText('Cursor frequency').textContent).toBe('1/Δt 5.00 Hz');
    expect(screen.getByText('Between cursors A–B', { exact: false })).toBeTruthy();
    const row = screen.getByRole('row', { name: 'GP25 200.00 ms 5.00 Hz 25.0%' });
    expect(row).toBeTruthy();
  });

  it('drags cursor handles, bypasses snap with Alt, and supports slider arrow adjustment', () => {
    render(<LogicAnalyzer events={events} timeUs={2_000_000} channels={channels} />);
    const plot = waveform();
    fireEvent.pointerDown(plot, { button: 0, clientX: 33, clientY: 40 });
    fireEvent.pointerUp(plot);
    expect(screen.getByRole('slider', { name: 'Cursor A' }).getAttribute('aria-valuenow')).toBe('100000');
    const handle = screen.getByRole('slider', { name: 'Cursor A' }).querySelector('.la-cursor-hit')!;
    fireEvent.pointerDown(handle, { button: 0, clientX: 33, clientY: 40 });
    fireEvent.pointerMove(plot, { clientX: 96, clientY: 40 });
    fireEvent.pointerUp(plot);
    expect(screen.getByRole('slider', { name: 'Cursor A' }).getAttribute('aria-valuenow')).toBe('300000');
    fireEvent.pointerDown(plot, { button: 0, clientX: 33, clientY: 40, altKey: true });
    fireEvent.pointerUp(plot);
    expect(screen.getByRole('slider', { name: 'Cursor B' }).getAttribute('aria-valuenow')).toBe('103125');
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Cursor B' }), { key: 'ArrowRight' });
    expect(screen.getByRole('slider', { name: 'Cursor B' }).getAttribute('aria-valuenow')).toBe('123125');
    expect(screen.getByText('Live', { exact: false })).toBeTruthy();
  });

  it('zooms around wheel position, supports Shift pan, arrows and Fit', () => {
    render(<LogicAnalyzer events={events} timeUs={3_000_000} channels={channels} />);
    const plot = waveform();
    fireEvent.wheel(plot, { deltaY: -Math.log(2) / 0.002, clientX: 160 });
    expect(screen.getByLabelText('Visible time window').textContent).toBe('1.000 s');
    expect(screen.getByText('1.250 s')).toBeTruthy();
    fireEvent.wheel(plot, { deltaY: 64, shiftKey: true });
    expect(screen.getByText('1.350 s')).toBeTruthy();
    fireEvent.keyDown(plot, { key: 'ArrowRight' });
    expect(screen.getByText('1.450 s')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fit' }));
    expect(screen.getByLabelText('Visible time window').textContent).toBe('2.000 s');
    expect(screen.getByText('Live', { exact: false })).toBeTruthy();
  });

  it('pans by dragging the time axis', () => {
    render(<LogicAnalyzer events={events} timeUs={3_000_000} channels={channels} />);
    const plot = waveform();
    fireEvent.pointerDown(plot, { button: 0, pointerId: 1, clientX: 320, clientY: 10 });
    fireEvent.pointerMove(plot, { pointerId: 1, clientX: 160, clientY: 10 });
    fireEvent.pointerUp(plot, { pointerId: 1 });
    expect(plot.querySelector('.la-tick')?.textContent).toBe('1.500 s');
  });

  it('arms only for new matching edges, recenters once and supports R rearm', () => {
    vi.useFakeTimers();
    const initial = events.slice(0, 3);
    const { rerender } = render(<LogicAnalyzer events={initial} timeUs={200_000} channels={channels} />);
    fireEvent.click(screen.getByRole('button', { name: 'Arm' }));
    expect(screen.getByRole('status', { name: 'Trigger status' }).textContent).toContain('Armed');
    rerender(<LogicAnalyzer events={events} timeUs={800_000} channels={channels} />);
    advanceSample();
    expect(screen.getByRole('status', { name: 'Trigger status' }).textContent).toBe('Triggered at 300.00 ms');
    expect(screen.getByLabelText('Trigger at 300.00 ms')).toBeTruthy();
    fireEvent.keyDown(waveform(), { key: 'r' });
    expect(screen.getByRole('status', { name: 'Trigger status' }).textContent).toContain('Armed');
  });

  it('does not trigger on edges already received before arming, even before the next render sample', () => {
    vi.useFakeTimers();
    const { rerender } = render(<LogicAnalyzer events={events.slice(0, 3)} timeUs={200_000} channels={channels} />);
    rerender(<LogicAnalyzer events={events.slice(0, 4)} timeUs={310_000} channels={channels} />);
    fireEvent.click(screen.getByRole('button', { name: 'Arm' }));
    advanceSample();
    expect(screen.getByRole('status', { name: 'Trigger status' }).textContent).toContain('Armed');
    rerender(<LogicAnalyzer events={events} timeUs={800_000} channels={channels} />);
    advanceSample();
    expect(screen.getByRole('status', { name: 'Trigger status' }).textContent).toBe('Triggered at 500.00 ms');
  });

  it('supports falling/either trigger selection without triggering on the retained baseline', () => {
    vi.useFakeTimers();
    const { rerender } = render(<LogicAnalyzer events={events.slice(0, 2)} timeUs={110_000} channels={channels} />);
    fireEvent.change(screen.getByLabelText('Trigger edge'), { target: { value: 'falling' } });
    fireEvent.click(screen.getByRole('button', { name: 'Arm' }));
    rerender(<LogicAnalyzer events={events} timeUs={800_000} channels={channels} />);
    advanceSample();
    expect(screen.getByRole('status', { name: 'Trigger status' }).textContent).toBe('Triggered at 150.00 ms');
  });

  it('coalesces ticks and resets cursors/viewport when simulation rewinds', () => {
    vi.useFakeTimers();
    const { rerender } = render(<LogicAnalyzer events={events} timeUs={3_000_000} channels={channels} />);
    const plot = waveform();
    fireEvent.keyDown(plot, { key: '+' });
    fireEvent.keyDown(plot, { key: '1' });
    expect(screen.getByRole('slider', { name: 'Cursor A' })).toBeTruthy();
    rerender(<LogicAnalyzer events={[]} timeUs={0} channels={channels} />);
    expect(screen.getByLabelText('Visible time window').textContent).toBe('1.000 s');
    advanceSample();
    expect(screen.queryByRole('slider', { name: 'Cursor A' })).toBeNull();
    expect(screen.getByLabelText('Visible time window').textContent).toBe('2.000 s');
  });

  it('derives channels with pinLabel and ignores duplicate levels and UART events', () => {
    const mixed: TraceEvent[] = [...events, { type: 'pin', pin: 14, timeUs: 750_000, level: 0 }, { type: 'pin', pin: 14, timeUs: 760_000, level: 0 }, { type: 'uart_tx', port: 0, timeUs: 800_000, text: 'hello' }];
    render(<LogicAnalyzer events={mixed} timeUs={2_000_000} pinLabel={pin => `D${pin}`} />);
    expect(screen.getByRole('img', { name: 'D14 digital signal' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'D25 digital signal' })).toBeTruthy();
    expect(indexTransitions(mixed).get(14)?.length).toBe(1);
  });

  it('derives labeled channels without changing the trace contract and handles empty buffers', () => {
    render(<LogicAnalyzer events={[]} timeUs={0} pinLabel={pin => `D${pin}`} />);
    expect(screen.getByText('No pin activity yet.', { exact: false })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Arm' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
