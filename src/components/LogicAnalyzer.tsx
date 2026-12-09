import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { TraceEvent } from '../contracts';
import {
  FIT_WINDOW_US, MAX_WINDOW_US, MIN_WINDOW_US, cursorMeasurement, formatFrequency, formatTime,
  indexTransitions, lowerBound, measureWindow, sampledDigitalPath, snapToTransition, zoomWindow,
} from './logicAnalyzerMath';
import type { TimeWindow } from './logicAnalyzerMath';
import './LogicAnalyzer.css';

type Channel = { pin: number; label: string; description: string };
const PICO_CHANNELS: Channel[] = [
  { pin: 25, label: 'GP25', description: 'LED' },
  { pin: 14, label: 'GP14', description: 'Button' },
];
const EMPTY_TRANSITIONS: Extract<TraceEvent, { type: 'pin' }>[] = [];
const ROW_HEIGHT = 48;
const AXIS_HEIGHT = 26;
const SNAP_PIXELS = 8;

type Props = {
  events: TraceEvent[];
  timeUs: number;
  channels?: Channel[];
  /** Derive channels from every distinct pin seen, rather than a fixed list. */
  pinLabel?: (pin: number) => string;
};
type Cursor = 'a' | 'b';
type Edge = 'rising' | 'falling' | 'either';
type Trigger = { pin: number; edge: Edge; armedAt: number | null; hit: number | null };

/** Coalesce simulation ticks at 10 Hz. Pointer/keyboard interactions stay immediate,
 * while the memoized SVG does not rebuild for every parent simulation frame. */
export function LogicAnalyzer(props: Props) {
  const latest = useRef(props);
  const liveTime = useRef(props.timeUs);
  latest.current = props;
  liveTime.current = props.timeUs;
  const [sample, setSample] = useState(props);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = latest.current;
      setSample(previous => previous.events === next.events && previous.timeUs === next.timeUs
        && previous.channels === next.channels && previous.pinLabel === next.pinLabel ? previous : next);
    }, 100);
    return () => window.clearInterval(timer);
  }, []);
  return <AnalyzerView {...sample} liveTime={liveTime} />;
}

const AnalyzerView = memo(function AnalyzerView({ events, timeUs, channels, pinLabel, liveTime }: Props & { liveTime: { current: number } }) {
  const helpId = useId();
  const index = useMemo(() => indexTransitions(events), [events]);
  const resolvedChannels = useMemo(() => pinLabel
    ? [...index.keys()].sort((a, b) => a - b).map(pin => ({ pin, label: pinLabel(pin), description: '' }))
    : channels ?? PICO_CHANNELS, [index, channels, pinLabel]);
  const [viewport, setViewport] = useState<{ start: number | null; span: number }>({ start: null, span: FIT_WINDOW_US });
  const start = viewport.start ?? Math.max(0, timeUs - viewport.span);
  const end = start + viewport.span;
  const currentWindow = { start, span: viewport.span };
  const [cursors, setCursors] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  const [activeCursor, setActiveCursor] = useState<Cursor>('a');
  const [trigger, setTrigger] = useState<Trigger>({ pin: resolvedChannels[0]?.pin ?? 25, edge: 'rising', armedAt: null, hit: null });
  const triggerPin = resolvedChannels.some(channel => channel.pin === trigger.pin) ? trigger.pin : resolvedChannels[0]?.pin ?? 25;
  const plotRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(640);
  const hover = useRef<{ ratio: number; channel: number } | null>(null);
  const drag = useRef<{ kind: Cursor | 'pan'; x: number; window: TimeWindow } | null>(null);
  const previousTime = useRef(timeUs);

  useEffect(() => {
    const element = plotRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(1, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, [resolvedChannels.length]);

  useEffect(() => {
    if (timeUs < previousTime.current) {
      setViewport({ start: null, span: FIT_WINDOW_US });
      setCursors({ a: null, b: null });
      setTrigger(previous => ({ ...previous, armedAt: null, hit: null }));
    }
    previousTime.current = timeUs;
  }, [timeUs]);

  useEffect(() => {
    if (trigger.armedAt === null || timeUs < trigger.armedAt) return;
    const transitions = index.get(triggerPin) ?? EMPTY_TRANSITIONS;
    // The first retained value is a baseline, not an observed edge.
    const first = Math.max(1, lowerBound(transitions, trigger.armedAt));
    const match = transitions.slice(first).find(event => event.timeUs > trigger.armedAt!
      && (trigger.edge === 'either' || event.level === (trigger.edge === 'rising' ? 1 : 0)));
    if (!match) return;
    setViewport(previous => ({ start: Math.max(0, match.timeUs - previous.span / 2), span: previous.span }));
    setTrigger(previous => ({ ...previous, armedAt: null, hit: match.timeUs }));
  }, [index, timeUs, trigger.armedAt, trigger.edge, triggerPin]);

  useEffect(() => {
    const element = plotRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      if (!bounds.width) return;
      const delta = (event.deltaY || event.deltaX) * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? bounds.width : 1);
      if (event.shiftKey) {
        setViewport({ start: Math.max(0, start + delta / bounds.width * viewport.span), span: viewport.span });
      } else {
        setViewport(zoomWindow({ start, span: viewport.span }, Math.exp(Math.max(-2, Math.min(2, delta * 0.002))), (event.clientX - bounds.left) / bounds.width));
      }
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [start, viewport.span, resolvedChannels.length]);

  const delta = cursorMeasurement(cursors.a, cursors.b);
  const measurementStart = delta ? Math.min(cursors.a!, cursors.b!) : start;
  const measurementEnd = delta ? Math.max(cursors.a!, cursors.b!) : end;
  const measurements = useMemo(() => resolvedChannels.map(channel => ({ ...channel,
    measurement: measureWindow(index.get(channel.pin) ?? EMPTY_TRANSITIONS, measurementStart, measurementEnd),
  })), [index, resolvedChannels, measurementStart, measurementEnd]);
  const paths = useMemo(() => resolvedChannels.map(channel => sampledDigitalPath(
    index.get(channel.pin) ?? EMPTY_TRANSITIONS, start, end, width, 10, 36,
  )), [index, resolvedChannels, start, end, width]);

  function arm() {
    setTrigger(previous => ({ ...previous, pin: triggerPin, armedAt: liveTime.current, hit: null }));
  }
  function pan(amount: number) {
    setViewport({ start: Math.max(0, start + amount), span: viewport.span });
  }
  function placeCursor(cursor: Cursor, ratio: number, channel: number, bypass: boolean) {
    const time = start + Math.max(0, Math.min(1, ratio)) * viewport.span;
    const transitions = index.get(resolvedChannels[channel]?.pin) ?? EMPTY_TRANSITIONS;
    const snapped = snapToTransition(time, transitions, viewport.span / width * SNAP_PIXELS, bypass);
    // Never snap outside the visible window.
    setCursors(previous => ({ ...previous, [cursor]: Math.max(start, Math.min(end, snapped)) }));
  }
  function pointerPosition(event: PointerEvent<SVGSVGElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = bounds.width ? (event.clientX - bounds.left) / bounds.width : 0;
    const y = bounds.height ? (event.clientY - bounds.top) / bounds.height * (AXIS_HEIGHT + resolvedChannels.length * ROW_HEIGHT) : AXIS_HEIGHT;
    const channel = Math.max(0, Math.min(resolvedChannels.length - 1, Math.floor((y - AXIS_HEIGHT) / ROW_HEIGHT)));
    return { ratio, channel, y, bounds };
  }
  function onPointerDown(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const position = pointerPosition(event);
    const cursor = (event.target as Element).closest('[data-cursor]')?.getAttribute('data-cursor') as Cursor | null;
    if (position.y < AXIS_HEIGHT && !cursor) {
      drag.current = { kind: 'pan', x: event.clientX, window: currentWindow };
      return;
    }
    const chosen = cursor ?? activeCursor;
    drag.current = { kind: chosen, x: event.clientX, window: currentWindow };
    placeCursor(chosen, position.ratio, position.channel, event.altKey);
    if (!cursor) setActiveCursor(chosen === 'a' ? 'b' : 'a');
  }
  function onPointerMove(event: PointerEvent<SVGSVGElement>) {
    const position = pointerPosition(event);
    hover.current = { ratio: position.ratio, channel: position.channel };
    if (drag.current?.kind === 'pan') {
      const { x, window } = drag.current;
      setViewport({ start: Math.max(0, window.start - (event.clientX - x) / (position.bounds.width || width) * window.span), span: window.span });
    } else if (drag.current) {
      placeCursor(drag.current.kind, position.ratio, position.channel, event.altKey);
    }
  }
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if ((event.target as Element).closest('button, select, input')) return;
    const key = event.key.toLowerCase();
    if (!['arrowleft', 'arrowright', '+', '=', '-', '_', '1', '2', 'r'].includes(key)) return;
    event.preventDefault();
    if (key === 'arrowleft' || key === 'arrowright') pan(viewport.span * (key === 'arrowleft' ? -0.1 : 0.1));
    if (key === '+' || key === '=') setViewport(zoomWindow(currentWindow, 0.5, hover.current?.ratio));
    if (key === '-' || key === '_') setViewport(zoomWindow(currentWindow, 2, hover.current?.ratio));
    if (key === '1' || key === '2') placeCursor(key === '1' ? 'a' : 'b', hover.current?.ratio ?? 0.5, hover.current?.channel ?? 0, event.altKey);
    if (key === 'r') arm();
  }
  function cursorKey(event: KeyboardEvent<SVGGElement>, cursor: Cursor) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const position = cursors[cursor] ?? start;
    setCursors(previous => ({ ...previous, [cursor]: Math.max(start, Math.min(end, position + viewport.span / 100 * (event.key === 'ArrowLeft' ? -1 : 1))) }));
  }

  return (
    <section className="analyzer logic-analyzer" aria-label="GPIO logic analyzer" onKeyDown={onKeyDown}>
      <div className="panel-heading"><h3>Logic analyzer</h3><span>{viewport.start === null ? 'Live' : 'Paused view'} · simulation time</span></div>
      <div className="la-toolbar" role="group" aria-label="Waveform controls">
        <div className="la-control-group">
          <button type="button" aria-label="Zoom out" disabled={viewport.span >= MAX_WINDOW_US} onClick={() => setViewport(zoomWindow(currentWindow, 2))}>−</button>
          <output aria-label="Visible time window">{formatTime(viewport.span)}</output>
          <button type="button" aria-label="Zoom in" disabled={viewport.span <= MIN_WINDOW_US} onClick={() => setViewport(zoomWindow(currentWindow, 0.5))}>+</button>
          <button type="button" onClick={() => setViewport({ start: null, span: FIT_WINDOW_US })}>Fit</button>
        </div>
        <div className="la-control-group" role="group" aria-label="Place cursor">
          {(['a', 'b'] as const).map(cursor => <button type="button" key={cursor} aria-pressed={activeCursor === cursor} onClick={() => setActiveCursor(cursor)}>Cursor {cursor.toUpperCase()}</button>)}
          <button type="button" disabled={cursors.a === null && cursors.b === null} onClick={() => setCursors({ a: null, b: null })}>Clear</button>
        </div>
      </div>
      <div className="la-trigger" role="group" aria-label="Edge trigger">
        <span>Trigger</span>
        <select aria-label="Trigger channel" value={resolvedChannels.length ? triggerPin : ''} disabled={!resolvedChannels.length} onChange={event => setTrigger(previous => ({ ...previous, pin: Number(event.target.value), armedAt: null, hit: null }))}>
          {!resolvedChannels.length && <option value="">No pins yet</option>}
          {resolvedChannels.map(channel => <option key={channel.pin} value={channel.pin}>{channel.label}</option>)}
        </select>
        <select aria-label="Trigger edge" value={trigger.edge} disabled={!resolvedChannels.length} onChange={event => setTrigger(previous => ({ ...previous, edge: event.target.value as Edge, armedAt: null, hit: null }))}>
          <option value="rising">Rising</option><option value="falling">Falling</option><option value="either">Either edge</option>
        </select>
        <button type="button" disabled={!resolvedChannels.length} onClick={arm}>{trigger.armedAt !== null ? 'Rearm' : 'Arm'}</button>
        <span role="status" aria-label="Trigger status">{!resolvedChannels.length ? 'Waiting for pin activity' : trigger.armedAt !== null ? 'Armed · waiting for edge' : trigger.hit !== null ? `Triggered at ${formatTime(trigger.hit)}` : 'Idle'}</span>
      </div>
      {!resolvedChannels.length ? <p className="analyzer-empty">No pin activity yet. Pins appear here when the firmware drives them.</p> : <>
        <div className="la-signals">
          <div className="la-labels"><span>GPIO</span>{resolvedChannels.map(channel => <div key={channel.pin}><strong>{channel.label}</strong>{channel.description && <small>{channel.description}</small>}</div>)}</div>
          <svg ref={plotRef} className="la-waveform" viewBox={`0 0 ${width} ${AXIS_HEIGHT + ROW_HEIGHT * resolvedChannels.length}`} preserveAspectRatio="none" tabIndex={0} role="group" aria-label="Signal waveform" aria-describedby={helpId}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerLeave={() => { hover.current = null; }}
            onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}>
            <rect className="la-axis" x="0" y="0" width={width} height={AXIS_HEIGHT} />
            {[0, 1, 2, 3, 4].map(tick => {
              const x = tick * width / 4;
              return <g key={tick}><line className="la-grid" x1={x} x2={x} y1={AXIS_HEIGHT} y2={AXIS_HEIGHT + ROW_HEIGHT * resolvedChannels.length} /><text className="la-tick" x={x} y="16" textAnchor={tick === 0 ? 'start' : tick === 4 ? 'end' : 'middle'}>{formatTime(start + tick * viewport.span / 4)}</text></g>;
            })}
            {resolvedChannels.map((channel, i) => <g key={channel.pin} transform={`translate(0 ${AXIS_HEIGHT + i * ROW_HEIGHT})`} role="img" aria-label={`${channel.label} digital signal`}><path d={paths[i]} className={`la-signal ${i % 2 ? 'la-secondary' : ''}`} /></g>)}
            {trigger.hit !== null && trigger.hit >= start && trigger.hit <= end && <g aria-label={`Trigger at ${formatTime(trigger.hit)}`}><line className="la-trigger-line" x1={(trigger.hit - start) / viewport.span * width} x2={(trigger.hit - start) / viewport.span * width} y1="0" y2={AXIS_HEIGHT + ROW_HEIGHT * resolvedChannels.length} /><text className="la-trigger-mark" x={(trigger.hit - start) / viewport.span * width} y="25">T</text></g>}
            {(['a', 'b'] as const).map(cursor => {
              const value = cursors[cursor];
              if (value === null || value < start || value > end) return null;
              const x = (value - start) / viewport.span * width;
              return <g key={cursor} data-cursor={cursor} className={`la-cursor la-cursor-${cursor}`} tabIndex={0} role="slider" aria-label={`Cursor ${cursor.toUpperCase()}`} aria-valuemin={start} aria-valuemax={end} aria-valuenow={value} aria-valuetext={formatTime(value)} aria-orientation="horizontal" onKeyDown={event => cursorKey(event, cursor)}>
                <line className="la-cursor-hit" x1={x} x2={x} y1="0" y2={AXIS_HEIGHT + ROW_HEIGHT * resolvedChannels.length} />
                <line className="la-cursor-line" x1={x} x2={x} y1="0" y2={AXIS_HEIGHT + ROW_HEIGHT * resolvedChannels.length} />
                <text x={Math.max(9, Math.min(width - 9, x))} y="12" textAnchor="middle">{cursor.toUpperCase()}</text>
              </g>;
            })}
          </svg>
        </div>
        <div className="la-readings" aria-label="Channel measurements">
          <div className="la-measure-heading"><strong>Measurements</strong><span>{delta ? 'Between cursors A–B' : 'Visible window'} · complete cycles</span></div>
          <table><thead><tr><th scope="col">Channel</th><th scope="col">Period</th><th scope="col">Frequency</th><th scope="col">Duty</th></tr></thead>
            <tbody>{measurements.map(({ pin, label, measurement }) => <tr key={pin}><th scope="row">{label}</th><td>{measurement ? formatTime(measurement.periodUs) : '—'}</td><td>{measurement ? formatFrequency(measurement.frequency) : '—'}</td><td>{measurement ? `${measurement.duty.toFixed(1)}%` : '—'}</td></tr>)}</tbody>
          </table>
          {measurements.some(channel => !channel.measurement) && <p className="la-waiting">— Need two rising edges in the measurement range.</p>}
        </div>
      </>}
      <div className="analyzer-footer la-footer">
        <span>A {cursors.a === null ? '—' : formatTime(cursors.a)}</span><span>B {cursors.b === null ? '—' : formatTime(cursors.b)}</span>
        <output aria-label="Cursor delta">Δt {delta ? formatTime(delta.deltaUs) : '—'}</output>
        <output aria-label="Cursor frequency">1/Δt {delta?.frequency != null ? formatFrequency(delta.frequency) : '—'}</output>
      </div>
      <p id={helpId} className="la-help">Wheel: zoom · Shift + wheel: pan · Drag time axis: pan · Click: place cursor · Alt: no snap · ←/→: pan · +/−: zoom · 1/2: cursors · R: rearm</p>
    </section>
  );
});
