import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { ArrowCounterClockwise, ArrowUUpLeft, ArrowsInSimple, ArrowsOutSimple, Cursor, Hand, MagnifyingGlass, Minus, Plus, Trash, X } from '@phosphor-icons/react';
import { BOARD_PINOUTS, LIVE_PIN_INDEX } from '../board-pinouts';
import { BREADBOARD_PARTS } from '../breadboard-parts';
import { samePinRef } from '../breadboard-contracts';
import type { BoardKey, BreadboardLayout, PinRef, PlacedComponent, Wire } from '../breadboard-contracts';
import type { CircuitScenario } from '../learning/circuit-types';
import { inspectCircuit } from '../learning/circuit-model';
import { BREADBOARD_BODY, BREADBOARD_HOLES, WIRE_COLORS, connectionWarnings, decodePhysicalLayout, describeRef, holeNet, holePoint, physicalLedStates, physicalNets, pinRefKey, placementIssues, toPhysicalLayout } from '../physical-breadboard';
import type { BenchPoint } from '../physical-breadboard';
import { BenchBoard, BenchPart, boardPinPoint, componentCenter, componentPinPoint } from './BenchArtwork';
import { BenchSchematic } from './BenchSchematic';
import './breadboard.css';

// Standalone board drawings also expose this typed pin interaction interface.
export type PinWiringProps = { ref: (el: HTMLElement | null) => void; onClick: () => void; className: string };
export type BoardWiring = { pin(pinId: string): PinWiringProps };
type BreadboardProps = {
  boardKey: BoardKey; pins: number[]; layout?: BreadboardLayout;
  onLayoutChange?: (layout: BreadboardLayout) => void; scenario?: CircuitScenario;
  enabled?: boolean; onButton?: (pressed: boolean) => void;
};
type Selection = { kind: 'part' | 'wire' | 'hole'; id: string } | null;
type View = { x: number; y: number; scale: number };
type Drag = { pointerId: number; start: BenchPoint; last: BenchPoint; part?: string; leg?: { instanceId: string; pinId: string }; view: View; moved: boolean };
type LegGhost = { instanceId: string; pinId: string; x: number; y: number };
/** How far a single lead can be nudged from its seated spot in one drag — short enough
 * that it reads as "bending this lead a bit," never as relocating the whole part. */
const MAX_LEG_REACH = 150;
/** Default spacing (world px, ~24px/hole) between a freshly-placed part's seated leads —
 * wide enough for a resistor's body and bands; adjacent-hole pitch suits everything else. */
const DEFAULT_LEG_PITCH: Record<string, number> = { resistor: 120 };
const EMPTY: BreadboardLayout = { version: 2, components: [], wires: [] };
const STORAGE_PREFIX = 'firmware-academy:breadboard:';
const PARTS = new Map(BREADBOARD_PARTS.map(part => [part.id, part]));
const pointDistance = (a: BenchPoint, b: BenchPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const wirePath = (points: BenchPoint[], liftBias = 0): string => {
  if (points.length < 2) return '';
  if (points.length === 2) {
    const [p0, p1] = points;
    const span = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const lift = Math.min(90, Math.max(24, span * 0.24) + liftBias);
    return `M${p0.x} ${p0.y} C${p0.x} ${p0.y - lift}, ${p1.x} ${p1.y - lift}, ${p1.x} ${p1.y}`;
  }
  let d = `M${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }
  return d;
};
const editable = (target: EventTarget | null) => target instanceof HTMLElement && !!target.closest('input,select,textarea,[contenteditable=true]');

function loadLayout(boardKey: BoardKey): BreadboardLayout {
  try { return decodePhysicalLayout(JSON.parse(localStorage.getItem(STORAGE_PREFIX + boardKey) ?? 'null'), boardKey) ?? structuredClone(EMPTY); }
  catch { return structuredClone(EMPTY); }
}

export function Breadboard(props: BreadboardProps) {
  return <PhysicalBench key={`${props.boardKey}:${props.scenario?.id ?? 'free'}`} {...props} />;
}

/** THESIS: an actual bench, not cards connected by lines. OWN-WORLD: teal PCB,
 * ivory plastic, metal leads, colored jumpers; existing app tokens frame the task.
 * STORY: inspect a strip, place leads, wire, then explain the same electrical nets.
 * FIRST VIEWPORT: Uno left, breadboard right; a compact tool strip and zoom HUD.
 * FORM: user-approved physical top-down workspace with progressive guidance. */
function PhysicalBench({ boardKey, pins, layout: controlled, onLayoutChange, scenario, enabled = false, onButton }: BreadboardProps) {
  const isolated = controlled !== undefined || scenario !== undefined;
  const [local, setLocal] = useState(() => isolated ? structuredClone(scenario?.initialLayout ?? EMPTY) : loadLayout(boardKey));
  const layout = useMemo(() => toPhysicalLayout(controlled ?? local), [controlled, local]);
  const current = useRef(layout); current.current = layout;
  const history = useRef<BreadboardLayout[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [selection, setSelection] = useState<Selection>(null);
  const [pending, setPending] = useState<PinRef | null>(null);
  const [route, setRoute] = useState<BenchPoint[]>([]);
  const [cursor, setCursor] = useState<BenchPoint | null>(null);
  const [hover, setHover] = useState<PinRef | null>(null);
  const [message, setMessage] = useState('Select a pin or free hole to start a jumper.');
  const [mode, setMode] = useState<'wire' | 'pan'>('wire');
  const [color, setColor] = useState<string>(WIRE_COLORS[3]);
  const [view, setView] = useState<View>({ x: 0, y: 0, scale: 1 });
  const viewRef = useRef(view); viewRef.current = view;
  const [expanded, setExpanded] = useState(false);
  const [explain, setExplain] = useState(false);
  const [finder, setFinder] = useState(false);
  const [query, setQuery] = useState('');
  const [located, setLocated] = useState<PinRef | null>(null);
  const [adding, setAdding] = useState(false);
  const [dragPreview, setDragPreview] = useState<{ id: string; x: number; y: number } | null>(null);
  const [legDragPreview, setLegDragPreview] = useState<LegGhost | null>(null);
  const [snapTargets, setSnapTargets] = useState<BenchPoint[]>([]);
  const [placing, setPlacing] = useState<string | null>(null);
  const [placingPoint, setPlacingPoint] = useState<BenchPoint | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const connectHere = useRef<HTMLButtonElement>(null);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, BenchPoint>());
  const pinch = useRef<{ distance: number; center: BenchPoint; view: View } | null>(null);
  const space = useRef(false);
  const suppressClick = useRef(false);
  const press = useRef(false);
  const buttonCallback = useRef(onButton); buttonCallback.current = onButton;
  const initialFit = useRef(false);
  const boardPins = useMemo(() => BOARD_PINOUTS[boardKey].headers.flatMap(header => header.pins).filter(pin => boardPinPoint(boardKey, pin.id)), [boardKey]);
  const inspection = useMemo(() => scenario ? inspectCircuit(layout, scenario) : null, [layout, scenario]);
  const lit = useMemo(() => scenario ? undefined : physicalLedStates(layout, boardKey, pins), [layout, boardKey, pins, scenario]);
  const nets = useMemo(() => physicalNets(layout, boardKey), [layout, boardKey]);
  const safetyWarnings = useMemo(() => connectionWarnings(layout, boardKey), [layout, boardKey]);
  const occupied = useMemo(() => {
    const result = new Map<string, string>();
    for (const part of layout.components) for (const [pin, hole] of Object.entries(part.holes ?? {})) result.set(hole, `${part.instanceId} ${pin}`);
    for (const wire of layout.wires) for (const ref of [wire.a, wire.b]) if (ref.kind === 'breadboard') result.set(ref.pinId, `jumper ${wire.id}`);
    return result;
  }, [layout]);
  const selectedPart = selection?.kind === 'part' ? layout.components.find(part => part.instanceId === selection.id) : undefined;
  const selectedWire = selection?.kind === 'wire' ? layout.wires.find(wire => wire.id === selection.id) : undefined;
  const activeRef = hover ?? pending ?? located ?? (selection?.kind === 'hole' ? { kind: 'breadboard' as const, pinId: selection.id } : null);
  const activeNet = activeRef ? nets.get(pinRefKey(activeRef)) : undefined;
  const selectedDefinition = selectedPart ? PARTS.get(selectedPart.componentId) : undefined;
  const locatedSeat = located?.kind === 'component' ? layout.components.find(part => part.instanceId === located.instanceId)?.holes?.[located.pinId] : undefined;
  const locatedCanAct = located && !!endpointPoint(located) && (located.kind !== 'breadboard' || !occupied.has(located.pinId));

  function publish(next: BreadboardLayout, remember = true) {
    if (remember) { history.current = [...history.current.slice(-39), current.current]; setUndoCount(history.current.length); }
    current.current = next;
    if (controlled === undefined) setLocal(next);
    onLayoutChange?.(next);
  }
  function updatePart(id: string, update: Partial<PlacedComponent>) {
    const next = { ...current.current, components: current.current.components.map(part => part.instanceId === id ? { ...part, ...update } : part) };
    const issues = placementIssues(next);
    if (issues.length) { setMessage(issues[0]); return false; }
    if (pending?.kind === 'component' && pending.instanceId === id) { setPending(null); setRoute([]); }
    publish(next); return true;
  }
  function undo() {
    const previous = history.current.pop();
    if (!previous) return;
    publish(previous, false); setUndoCount(history.current.length);
    setSelection(null); setPending(null); setLocated(null); setHover(null); setRoute([]); setMessage('Last edit undone.');
  }
  function removeSelection() {
    if (!selection) return;
    const next = current.current;
    if (selection.kind === 'wire') publish({ ...next, wires: next.wires.filter(wire => wire.id !== selection.id) });
    if (selection.kind === 'part') publish({ ...next, components: next.components.filter(part => part.instanceId !== selection.id), wires: next.wires.filter(wire => ![wire.a, wire.b].some(ref => ref.kind === 'component' && ref.instanceId === selection.id)) });
    setSelection(null); setPending(null); setLocated(null); setHover(null); setRoute([]); setMessage('✓ Removed. Press Ctrl/⌘+Z to undo.');
  }
  const setViewport = useCallback((next: View) => { viewRef.current = next; setView(next); }, []);
  const fit = useCallback(() => {
    const element = canvas.current;
    if (!element) return;
    const bounds = { left: 35, top: 105, right: 1345, bottom: 620 };
    for (const part of current.current.components) {
      const center = componentCenter(part);
      bounds.left = Math.min(bounds.left, center.x - 90); bounds.right = Math.max(bounds.right, center.x + 90);
      bounds.top = Math.min(bounds.top, center.y - 75); bounds.bottom = Math.max(bounds.bottom, center.y + 80);
    }
    const width = element.clientWidth, height = element.clientHeight;
    const scale = Math.max(.18, Math.min(1.7, (width - 48) / (bounds.right - bounds.left), (height - 64) / (bounds.bottom - bounds.top)));
    setViewport({ scale, x: (width - (bounds.right - bounds.left) * scale) / 2 - bounds.left * scale, y: (height - (bounds.bottom - bounds.top) * scale) / 2 - bounds.top * scale });
  }, [setViewport]);
  function zoom(scale: number, at?: BenchPoint) {
    const element = canvas.current; if (!element) return;
    const old = viewRef.current;
    const nextScale = Math.max(.18, Math.min(4, scale));
    const anchor = at ?? { x: element.clientWidth / 2, y: element.clientHeight / 2 };
    setViewport({ scale: nextScale, x: anchor.x - (anchor.x - old.x) / old.scale * nextScale, y: anchor.y - (anchor.y - old.y) / old.scale * nextScale });
  }
  function endpointPoint(ref: PinRef): BenchPoint | undefined {
    if (ref.kind === 'board') return boardPinPoint(boardKey, ref.pinId);
    if (ref.kind === 'breadboard') return holePoint(ref.pinId);
    const part = current.current.components.find(part => part.instanceId === ref.instanceId);
    return part ? componentPinPoint(part, ref.pinId) : undefined;
  }
  function focusPoint(point: BenchPoint, minimumScale: number) {
    setExplain(false);
    requestAnimationFrame(() => {
      const element = canvas.current; if (!element) return;
      const scale = Math.max(minimumScale, viewRef.current.scale);
      setViewport({ scale, x: element.clientWidth / 2 - point.x * scale, y: element.clientHeight / 2 - point.y * scale });
    });
  }
  function locate(ref: PinRef) {
    const point = endpointPoint(ref);
    if (!point) return;
    focusPoint(point, 1.8);
    setLocated(ref); setHover(null); setFinder(false);
    setMessage(`${describeRef(ref, layout, boardKey)} highlighted. Select its socket or use the connection button below.`);
    requestAnimationFrame(() => connectHere.current?.focus({ preventScroll: true }));
  }
  function choose(ref: PinRef) {
    if (!endpointPoint(ref) || (pending && !endpointPoint(pending))) {
      setPending(null); setLocated(null); setRoute([]);
      setMessage('That endpoint no longer exists. Select a pin or socket on the current circuit.');
      return;
    }
    setLocated(ref);
    if (ref.kind === 'breadboard') {
      setSelection({ kind: 'hole', id: ref.pinId });
      if (occupied.has(ref.pinId)) { setMessage(`${ref.pinId} contains ${occupied.get(ref.pinId)}. Choose a free socket in its highlighted connected group.`); return; }
    }
    if (ref.kind === 'component') {
      const part = layout.components.find(part => part.instanceId === ref.instanceId);
      if (part?.holes?.[ref.pinId]) {
        setSelection({ kind: 'part', id: part.instanceId });
        setLocated({ kind: 'breadboard', pinId: part.holes[ref.pinId] });
        setMessage(`${ref.pinId} is inserted in ${part.holes[ref.pinId]}. Connect a free hole in the same strip.`); return;
      }
    }
    if (!pending) { setPending(ref); setRoute([]); setMessage(`● Connecting from ${describeRef(ref, layout, boardKey)} — click destination to complete wire, or click empty bench to add a bend.`); return; }
    if (samePinRef(pending, ref)) { setPending(null); setRoute([]); setMessage('Jumper cancelled.'); return; }
    if (layout.wires.some(wire => samePinRef(wire.a, pending) && samePinRef(wire.b, ref) || samePinRef(wire.b, pending) && samePinRef(wire.a, ref))) { setMessage('Those terminals already have a jumper.'); return; }
    if (layout.wires.length >= 128) { setMessage('The bench supports 128 jumpers. Remove one before adding another.'); return; }
    const wire: Wire = { id: `wire-${crypto.randomUUID()}`, a: pending, b: ref, status: 'ok', color, ...(route.length ? { bends: route } : {}) };
    const next = { ...current.current, wires: [...current.current.wires, wire] };
    const issues = placementIssues(next);
    if (issues.length) { setMessage(issues[0]); return; }
    publish(next); setPending(null); setRoute([]); setCursor(null); setSelection({ kind: 'wire', id: wire.id });
    setMessage(`✓ Connected ${describeRef(wire.a, layout, boardKey)} → ${describeRef(wire.b, layout, boardKey)}. Click another pin to start a new wire.`);
  }
  function trySeat(componentId: string, anchor: BenchPoint): Record<string, string> | null {
    const definition = PARTS.get(componentId);
    if (!definition) return null;
    const used = new Set(occupied.keys());
    const holes: Record<string, string> = {};
    for (let index = 0; index < definition.pins.length; index++) {
      const pin = definition.pins[index];
      const desired = { x: anchor.x + index * (DEFAULT_LEG_PITCH[componentId] ?? 26), y: anchor.y + 48 };
      let closest: { id: string; distance: number } | null = null;
      for (const hole of BREADBOARD_HOLES) {
        if (used.has(hole.id)) continue;
        const distance = pointDistance(hole, desired);
        if (!closest || distance < closest.distance) closest = { id: hole.id, distance };
      }
      if (!closest || closest.distance > 17) return null;
      holes[pin.id] = closest.id;
      used.add(closest.id);
    }
    return holes;
  }
  function addComponent(componentId: string, at?: BenchPoint) {
    if (layout.components.length >= 32) { setMessage('The bench supports 32 parts. Remove a part before adding another.'); return; }
    const definition = PARTS.get(componentId); if (!definition) return;
    const anchor = at ?? { x: 570 + layout.components.length % 4 * 170, y: 640 };
    const holes = trySeat(componentId, anchor) ?? {};
    const part: PlacedComponent = { instanceId: `${componentId}-${crypto.randomUUID().slice(0, 6)}`, componentId, x: anchor.x, y: anchor.y, holes, ...(componentId === 'resistor' ? { resistanceOhms: 330 } : {}) };
    publish({ ...layout, components: [...layout.components, part] });
    setSelection({ kind: 'part', id: part.instanceId }); setAdding(false); setPlacing(null); setPlacingPoint(null);
    setMessage(Object.keys(holes).length ? `${definition.name} added and seated. Drag its body to move it, or drag a single lead to nudge just that connection.` : `${definition.name} added. Drag its body onto the breadboard to seat it, or drag a single lead into a hole.`);
  }
  function pointerPoint(event: { clientX: number; clientY: number }): BenchPoint {
    const bounds = canvas.current!.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }
  function worldPoint(point: BenchPoint): BenchPoint { const v = viewRef.current; return { x: (point.x - v.x) / v.scale, y: (point.y - v.y) / v.scale }; }
  function pointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 && event.button !== 1) return;
    if ((event.target as Element).closest('.bench-hud')) return;
    const point = pointerPoint(event);
    if (placing && event.button === 0) { addComponent(placing, worldPoint(point)); suppressClick.current = true; return; }
    if (!pointers.current.size) suppressClick.current = false;
    pointers.current.set(event.pointerId, point);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { distance: pointDistance(a, b), center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view: { ...viewRef.current } };
      drag.current = null; setDragPreview(null); suppressClick.current = true;
      event.currentTarget.setPointerCapture(event.pointerId); return;
    }
    const target = event.target as Element;
    const part = target.closest('[data-part-id]')?.getAttribute('data-part-id') ?? undefined;
    const legEl = target.closest('[data-leg]');
    const leg = legEl?.getAttribute('data-leg') ?? undefined;
    const isEndpoint = target.closest('[data-endpoint]');
    const isWire = target.closest('[data-wire-id]');
    if (space.current || mode === 'pan' || event.button === 1 || part || leg || (!isEndpoint && !isWire)) {
      const legSeparator = leg ? leg.indexOf(':') : -1;
      const legRef = leg && legSeparator > 0 ? { instanceId: leg.slice(0, legSeparator), pinId: leg.slice(legSeparator + 1) } : undefined;
      drag.current = { pointerId: event.pointerId, start: point, last: point, view: { ...viewRef.current }, part: mode === 'wire' && !space.current && !legRef ? part : undefined, leg: mode === 'wire' && !space.current ? legRef : undefined, moved: false };
      event.currentTarget.setPointerCapture(event.pointerId);
      if (event.button === 1) event.preventDefault();
    }
  }
  function pointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const point = pointerPoint(event); if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, point);
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]; const gesture = pinch.current;
      const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const scale = Math.max(.18, Math.min(4, gesture.view.scale * pointDistance(a, b) / Math.max(1, gesture.distance)));
      setViewport({ scale, x: center.x - (gesture.center.x - gesture.view.x) / gesture.view.scale * scale, y: center.y - (gesture.center.y - gesture.view.y) / gesture.view.scale * scale }); return;
    }
    if (pending) setCursor(worldPoint(point));
    if (placing) setPlacingPoint(worldPoint(point));
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    state.last = point;
    if (pointDistance(point, state.start) > 5) state.moved = true;
    if (!state.moved) return;
    suppressClick.current = true;
    if (state.leg) {
      const legPart = current.current.components.find(item => item.instanceId === state.leg!.instanceId);
      const origin = legPart ? componentPinPoint(legPart, state.leg!.pinId) : undefined;
      if (origin) {
        const raw = { x: (point.x - state.start.x) / state.view.scale, y: (point.y - state.start.y) / state.view.scale };
        const reach = Math.hypot(raw.x, raw.y);
        const clamped = reach > MAX_LEG_REACH ? { x: raw.x * MAX_LEG_REACH / reach, y: raw.y * MAX_LEG_REACH / reach } : raw;
        const ghostPoint = { x: origin.x + clamped.x, y: origin.y + clamped.y };
        setLegDragPreview({ instanceId: state.leg.instanceId, pinId: state.leg.pinId, ...ghostPoint });
        // Find nearest snap target for visual feedback
        let nearest: BenchPoint | null = null, nearestDist = Infinity;
        for (const hole of BREADBOARD_HOLES) {
          if (occupied.has(hole.id)) continue;
          const d = pointDistance(hole, ghostPoint);
          if (d < nearestDist && d <= 30) { nearestDist = d; nearest = hole; }
        }
        setSnapTargets(nearest ? [nearest] : []);
      }
    } else if (state.part) {
      const delta = { x: (point.x - state.start.x) / state.view.scale, y: (point.y - state.start.y) / state.view.scale };
      setDragPreview({ id: state.part, ...delta });
      // Compute snap targets for all leads when dragging full part
      const partData = current.current.components.find(c => c.instanceId === state.part);
      if (partData) {
        const targets: BenchPoint[] = [];
        const usedHoles = new Set(occupied.keys());
        for (const pin of PARTS.get(partData.componentId)?.pins ?? []) {
          const old = componentPinPoint(partData, pin.id); if (!old) continue;
          const desired = { x: old.x + delta.x, y: old.y + delta.y };
          let nearest: BenchPoint | null = null, nearestDist = Infinity;
          for (const hole of BREADBOARD_HOLES) {
            if (usedHoles.has(hole.id)) continue;
            const d = pointDistance(hole, desired);
            if (d < nearestDist && d <= 25) { nearestDist = d; nearest = hole; }
          }
          if (nearest) { targets.push(nearest); usedHoles.add((nearest as typeof BREADBOARD_HOLES[0]).id); }
        }
        setSnapTargets(targets);
      }
    } else setViewport({ ...state.view, x: state.view.x + point.x - state.start.x, y: state.view.y + point.y - state.start.y });
  }
  function pointerUp(event: ReactPointerEvent<HTMLDivElement>, cancelled = false) {
    pointers.current.delete(event.pointerId);
    if (pinch.current) { if (pointers.current.size < 2) pinch.current = null; drag.current = null; setDragPreview(null); setLegDragPreview(null); setSnapTargets([]); return; }
    const state = drag.current; drag.current = null; setDragPreview(null); setLegDragPreview(null); setSnapTargets([]);
    if (!state || state.pointerId !== event.pointerId || cancelled) return;
    if (state.leg) {
      if (!state.moved) return;
      const legPart = current.current.components.find(item => item.instanceId === state.leg!.instanceId); if (!legPart) return;
      const origin = componentPinPoint(legPart, state.leg!.pinId); if (!origin) return;
      const raw = { x: (state.last.x - state.start.x) / state.view.scale, y: (state.last.y - state.start.y) / state.view.scale };
      const reach = Math.hypot(raw.x, raw.y);
      const clamped = reach > MAX_LEG_REACH ? { x: raw.x * MAX_LEG_REACH / reach, y: raw.y * MAX_LEG_REACH / reach } : raw;
      const desired = { x: origin.x + clamped.x, y: origin.y + clamped.y };
      let closest = BREADBOARD_HOLES[0], distance = Infinity;
      for (const hole of BREADBOARD_HOLES) { const d = pointDistance(hole, desired); if (d < distance) { distance = d; closest = hole; } }
      if (distance > 17) { setMessage('⚠ Lead released too far from any hole. Drag closer to a socket to connect.'); return; }
      const holes = { ...legPart.holes, [state.leg.pinId]: closest.id };
      const label = PARTS.get(legPart.componentId)?.pins.find(pin => pin.id === state.leg!.pinId)?.label ?? state.leg.pinId;
      if (updatePart(legPart.instanceId, { holes })) setMessage(`✓ ${label} lead moved to ${closest.id}. The rest of the part stayed in place.`);
      return;
    }
    if (!state.part) return;
    if (!state.moved) {
      setSelection({ kind: 'part', id: state.part }); setLocated(null);
      suppressClick.current = true;
      return;
    }
    const part = current.current.components.find(part => part.instanceId === state.part); if (!part) return;
    const delta = { x: (state.last.x - state.start.x) / state.view.scale, y: (state.last.y - state.start.y) / state.view.scale };
    const holes: Record<string, string> = {};
    let allSeated = true;
    for (const pin of PARTS.get(part.componentId)?.pins ?? []) {
      const old = componentPinPoint(part, pin.id)!;
      const desired = { x: old.x + delta.x, y: old.y + delta.y };
      let closest = BREADBOARD_HOLES[0], distance = Infinity;
      for (const hole of BREADBOARD_HOLES) { const d = pointDistance(hole, desired); if (d < distance) { distance = d; closest = hole; } }
      if (distance > 17) { allSeated = false; break; }
      holes[pin.id] = closest.id;
    }
    if (allSeated) {
      if (updatePart(part.instanceId, { holes })) setMessage(`✓ ${PARTS.get(part.componentId)?.name ?? 'Part'} seated. Leads now connect to strips ${Object.values(holes).join(' and ')}.`);
    } else {
      const center = componentCenter(part); const desired = { x: center.x + delta.x, y: center.y + delta.y };
      const inside = desired.x > 500 && desired.x < 1330 && desired.y > 160 && desired.y < 590;
      if (inside) setMessage('⚠ Leads not aligned with holes. Move closer to snap into place, or use the part inspector for exact placement.');
      else if (updatePart(part.instanceId, { holes: {}, x: Math.max(20, Math.min(1300, desired.x - 13)), y: Math.max(60, Math.min(690, desired.y - 18)) })) setMessage('Part lifted off breadboard. Drag it back to reconnect, or use the inspector to place leads manually.');
    }
  }
  function sceneClick(event: React.MouseEvent<HTMLDivElement>) {
    if (suppressClick.current) { suppressClick.current = false; return; }
    if ((event.target as Element).closest('[data-endpoint],[data-part-id],[data-wire-id],.bench-hud')) return;
    if (pending && mode === 'wire') {
      if (route.length < 16) {
        setRoute(points => [...points, worldPoint(pointerPoint(event))]);
        setMessage(`● Bend ${route.length + 1} added. Click destination to complete, or add more bends.`);
      } else {
        setMessage('Maximum 16 bends per wire. Click a destination to complete.');
      }
    }
    else { setSelection(null); setLocated(null); }
  }
  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (editable(event.target)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (placing) { setPlacing(null); setPlacingPoint(null); setMessage('Placement cancelled. Click + Parts to try again.'); }
      else if (pending) { setPending(null); setRoute([]); setMessage('Wire cancelled. Click a pin to start a new connection.'); }
      else if (finder || adding) { setFinder(false); setAdding(false); }
      else if (expanded) { setExpanded(false); expandButton.current?.focus(); }
      else setSelection(null);
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); undo(); }
    if (event.key === 'Delete' || event.key === 'Backspace') { if (selection && selection.kind !== 'hole') { event.preventDefault(); removeSelection(); } }
    if (event.target === canvas.current) {
      if (event.code === 'Space') { event.preventDefault(); space.current = true; }
      if (event.key === '+' || event.key === '=') { event.preventDefault(); zoom(viewRef.current.scale * 1.25); }
      if (event.key === '-') { event.preventDefault(); zoom(viewRef.current.scale / 1.25); }
      if (event.key === 'Home' || event.key === '0') { event.preventDefault(); fit(); }
      if (event.key.startsWith('Arrow')) { event.preventDefault(); const v = viewRef.current; setViewport({ ...v, x: v.x + (event.key === 'ArrowLeft' ? 50 : event.key === 'ArrowRight' ? -50 : 0), y: v.y + (event.key === 'ArrowUp' ? 50 : event.key === 'ArrowDown' ? -50 : 0) }); }
    }
    if (expanded && event.key === 'Tab' && root.current) {
      const focusable = [...root.current.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,[tabindex="0"]')].filter(element => element.getClientRects().length > 0);
      const first = focusable[0], last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
  }

  useEffect(() => {
    if (isolated) return;
    try { localStorage.setItem(STORAGE_PREFIX + boardKey, JSON.stringify(local)); }
    catch { setMessage('Browser storage is unavailable. Your edits remain available until you leave this bench.'); }
  }, [boardKey, local, isolated]);
  useLayoutEffect(() => {
    const element = canvas.current; if (!element) return;
    const observer = new ResizeObserver(() => { if (!initialFit.current && element.clientWidth > 0) { initialFit.current = true; fit(); } });
    observer.observe(element); return () => observer.disconnect();
  }, [fit]);
  useEffect(() => {
    const element = canvas.current; if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault(); const bounds = element.getBoundingClientRect();
      const old = viewRef.current; const scale = Math.max(.18, Math.min(4, old.scale * Math.exp(-event.deltaY * .008)));
      const anchor = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      setViewport({ scale, x: anchor.x - (anchor.x - old.x) / old.scale * scale, y: anchor.y - (anchor.y - old.y) / old.scale * scale });
    };
    element.addEventListener('wheel', wheel, { passive: false }); return () => element.removeEventListener('wheel', wheel);
  }, [setViewport]);
  useEffect(() => {
    if (!expanded) return;
    const old = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = old; };
  }, [expanded]);
  useEffect(() => () => { if (press.current) buttonCallback.current?.(false); }, []);
  useEffect(() => { if (!enabled && press.current) { press.current = false; buttonCallback.current?.(false); } }, [enabled]);

  const from = pending ? endpointPoint(pending) : undefined;
  const selectedNet = (ref: PinRef) => !!activeNet && nets.get(pinRefKey(ref)) === activeNet;
  function endpoint(ref: PinRef, point: BenchPoint) {
    const isPending = !!pending && samePinRef(pending, ref);
    const isLocated = !!located && samePinRef(located, ref);
    const isOccupied = ref.kind === 'breadboard' && occupied.has(ref.pinId);
    const live = ref.kind === 'board' ? pins[LIVE_PIN_INDEX[boardKey][ref.pinId]] : undefined;
    return <g key={pinRefKey(ref)} data-endpoint={pinRefKey(ref)} data-leg={ref.kind === 'component' ? `${ref.instanceId}:${ref.pinId}` : undefined} className={`bench-endpoint${selectedNet(ref) ? ' is-net' : ''}${isPending ? ' is-pending' : ''}${isLocated ? ' is-located' : ''}${isOccupied ? ' is-occupied' : ''}${live === 1 ? ' is-high' : ''}`} role="button" tabIndex={-1} aria-label={`${describeRef(ref, layout, boardKey)}${isOccupied ? ` occupied by ${occupied.get(ref.pinId)}` : ''}`} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(ref); } }} onClick={event => { event.stopPropagation(); if (suppressClick.current) { suppressClick.current = false; return; } if (mode === 'wire') choose(ref); }} onPointerEnter={() => setHover(ref)} onPointerLeave={() => setHover(null)}>
      <title>{describeRef(ref, layout, boardKey)}{ref.kind === 'breadboard' ? ` · ${holeNet(ref.pinId)} connected strip${isOccupied ? ' · occupied' : ''}` : live === undefined ? '' : ` · ${live ? 'HIGH' : 'LOW'}`}</title>
      {isLocated && <circle cx={point.x} cy={point.y} r="16" className="bench-pin-locator" />}
      <rect x={point.x - 5} y={point.y - 5} width="10" height="10" rx={ref.kind === 'board' ? 1 : 3} className="bench-socket-rim" />
      <circle cx={point.x} cy={point.y} r={isOccupied ? 3.5 : 2.4} className="bench-socket-core" />
      <circle cx={point.x} cy={point.y} r="10" className="bench-pin-hit" />
    </g>;
  }
  const findResults = useMemo<{ ref: PinRef; label: string }[]>(() => [
    ...boardPins.map(pin => ({ ref: { kind: 'board' as const, pinId: pin.id }, label: `${pin.id} · ${pin.id === 'VIN' ? 'external supply input' : pin.kind}${pin.voltage ? ` · ${pin.voltage} V` : ''}` })),
    ...layout.components.flatMap(part => (PARTS.get(part.componentId)?.pins ?? []).map(pin => ({ ref: { kind: 'component' as const, instanceId: part.instanceId, pinId: pin.id }, label: `${PARTS.get(part.componentId)?.name} ${part.instanceId} · ${pin.label}` }))),
    ...(query.trim() ? BREADBOARD_HOLES.filter(hole => hole.id.toLowerCase() === query.trim().toLowerCase()).map(hole => ({ ref: { kind: 'breadboard' as const, pinId: hole.id }, label: `Hole ${hole.id} · ${hole.net}` })) : []),
  ].filter(result => !query.trim() || result.label.toLowerCase().includes(query.trim().toLowerCase())), [boardPins, layout, query]);
  const statusRef = hover ?? located;
  return <div ref={root} className={`breadboard physical-bench${scenario ? ' breadboard-lesson' : ''}${expanded ? ' bench-expanded' : ''}`} role={expanded ? 'dialog' : 'region'} aria-modal={expanded || undefined} aria-label="Physical electronics bench" onKeyDown={keyDown}>
    <div className="bench-toolbar">
      <div className="bench-view-switch" role="group" aria-label="Circuit representation"><button type="button" aria-pressed={!explain} onClick={() => setExplain(false)}>Physical bench</button><button type="button" aria-pressed={explain} onClick={() => setExplain(true)}>Explain connections</button></div>
      <div className="bench-tools">
        <button type="button" onClick={() => { setAdding(value => !value); setFinder(false); }} aria-expanded={adding}>+ Parts</button>
        <button type="button" onClick={() => { setFinder(value => !value); setAdding(false); }} aria-expanded={finder}><MagnifyingGlass size={16} />Find a pin</button>
        <button type="button" onClick={undo} disabled={!undoCount} title="Undo last circuit edit (⌘/Ctrl Z)" aria-label="Undo circuit edit"><ArrowUUpLeft size={17} /></button>
        <button type="button" onClick={() => { publish(structuredClone(scenario?.initialLayout ?? EMPTY)); setSelection(null); setPending(null); setLocated(null); setHover(null); setRoute([]); setMessage(scenario ? 'Activity restored to its starting circuit. Undo is available.' : 'Bench cleared. Undo is available.'); }} aria-label={scenario ? 'Reset circuit' : 'Clear wiring'} title={scenario ? 'Reset circuit' : 'Clear wiring'}><ArrowCounterClockwise size={17} /></button>
        <button ref={expandButton} type="button" onClick={() => setExpanded(value => !value)} aria-label={expanded ? 'Close expanded bench' : 'Expand bench'} title={expanded ? 'Close expanded bench' : 'Expand bench'}>{expanded ? <ArrowsInSimple size={18} /> : <ArrowsOutSimple size={18} />}</button>
      </div>
    </div>
    {finder && <section className="bench-finder" aria-label="Pin finder"><div><strong>Find a pin or hole</strong><button type="button" aria-label="Close pin finder" onClick={() => setFinder(false)}><X size={17} /></button></div><input autoFocus type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="D8, GND, anode, c19…" aria-label="Search pins and holes" /><p>Locate first, then select the highlighted socket to wire it.</p><div className="bench-finder-results">{findResults.map(result => <button key={pinRefKey(result.ref)} type="button" onClick={() => locate(result.ref)}>{result.label}<span>Locate ↗</span></button>)}{!findResults.length && <p>No matching pin or hole. Try D8, GND, or a hole such as c19.</p>}</div></section>}
    {adding && <section className="bench-parts-bin" aria-label="Component parts bin">{BREADBOARD_PARTS.filter(part => !scenario || scenario.allowedParts.includes(part.id)).map(part => <button key={part.id} type="button" aria-pressed={placing === part.id} onClick={() => { setPlacing(part.id); setAdding(false); setPlacingPoint(null); setPending(null); setRoute([]); setMessage(`Click the breadboard to place the ${part.name}. Press Escape to cancel.`); }}>{part.id === 'resistor' ? <svg viewBox="0 0 64 30" aria-hidden="true"><path d="M1 15H63" stroke="#89979a" strokeWidth="3" /><rect x="17" y="6" width="30" height="18" rx="6" fill="#dfc18b" /><path d="M24 6V24 M31 6V24" stroke="#c74437" strokeWidth="4" /></svg> : part.id === 'led' ? <svg viewBox="0 0 64 30" aria-hidden="true"><path d="M27 18V29 M37 18V29" stroke="#89979a" strokeWidth="2" /><path d="M21 20V12A11 11 0 0 1 43 12V20Z" fill="#c5473f" /></svg> : <span className="bench-module-preview" aria-hidden="true" />}<span>{part.name}</span></button>)}</section>}
    <div className="bench-scene-wrap" hidden={explain}>
      <div ref={canvas} className={`bench-scene${mode === 'pan' ? ' is-pan' : ''}${placing ? ' is-placing' : ''}${pending ? ' has-pending' : ''}`} tabIndex={0} aria-label="Circuit canvas. Plus and minus zoom; arrows pan; Home fits the circuit. Use Find a pin for keyboard wiring." onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={event => pointerUp(event)} onPointerCancel={event => pointerUp(event, true)} onLostPointerCapture={event => { pointers.current.delete(event.pointerId); }} onClick={sceneClick} onKeyUp={event => { if (event.code === 'Space') space.current = false; }} onBlur={() => { space.current = false; }}>
        <svg className="bench-world" width="100%" height="100%" aria-label="Arduino and solderless breadboard physical wiring surface">
          <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
            <BenchBoard boardKey={boardKey} pins={pins} />
            <text x="500" y="118" className="bench-object-title">Solderless breadboard</text><text x="500" y="141" className="bench-object-caption">Five-hole strips · separate sides · continuous rails</text>
            <rect x={BREADBOARD_BODY.x + 3} y={BREADBOARD_BODY.y + 7} width={BREADBOARD_BODY.width} height={BREADBOARD_BODY.height} rx="14" fill="var(--bench-board-shadow)" />
            <rect {...BREADBOARD_BODY} rx="12" fill="#eeeae0" stroke="#c3c3b7" strokeWidth="2" />
            <rect x="524" y="382" width="786" height="17" rx="6" fill="#cbc9bf" /><path d="M532 388H1302" stroke="#b6b7af" strokeWidth="2" />
            {[189, 253, 526, 590].map((y, index) => <g key={y}><path d={`M548 ${y}H1280`} stroke={index % 2 ? '#4f8ab1' : '#c86758'} strokeWidth="2" /><text x="531" y={y + 5} fill={index % 2 ? '#376887' : '#9c4337'} fontSize="19">{index % 2 ? '−' : '+'}</text></g>)}
            {Array.from({ length: 30 }, (_, index) => <g key={index}><text className="bench-grid-label" x={565 + index * 24} y="267" textAnchor="middle" fill="#646c68" fontSize="12">{index + 1}</text><text className="bench-grid-label" x={565 + index * 24} y="518" textAnchor="middle" fill="#646c68" fontSize="12">{index + 1}</text></g>)}
            {Array.from('abcdefghij', (letter, index) => <g key={letter}><text className="bench-grid-label" x="542" y={(index < 5 ? 276 + index * 22 : 414 + (index - 5) * 22) + 4} textAnchor="middle" fill="#5d6863" fontSize="14">{letter}</text><text className="bench-grid-label" x="1293" y={(index < 5 ? 276 + index * 22 : 414 + (index - 5) * 22) + 4} textAnchor="middle" fill="#5d6863" fontSize="14">{letter}</text></g>)}
            {activeNet && BREADBOARD_HOLES.filter(hole => nets.get(pinRefKey({ kind: 'breadboard', pinId: hole.id })) === activeNet).map(hole => <circle key={`highlight:${hole.id}`} cx={hole.x} cy={hole.y} r="10" fill="#b4d7c0" />)}
            {BREADBOARD_HOLES.map(hole => endpoint({ kind: 'breadboard', pinId: hole.id }, hole))}
            {layout.wires.map((wire, index) => {
              const a = endpointPoint(wire.a), b = endpointPoint(wire.b); if (!a || !b) return null;
              const d = wirePath([a, ...(wire.bends ?? []), b], (index % 4) * 8);
              const isError = wire.status === 'overvoltage';
              const isSelected = selectedWire?.id === wire.id;
              return <g key={wire.id} data-wire-id={wire.id} className={`bench-jumper${isSelected ? ' is-selected' : ''}${isError ? ' bench-wire-error' : ''}`} onClick={event => { event.stopPropagation(); if (suppressClick.current) { suppressClick.current = false; return; } setSelection({ kind: 'wire', id: wire.id }); setLocated(null); setMessage(`Jumper ${index + 1} selected. Delete removes it; Undo restores it.`); }}>
                <title>Jumper {index + 1}: {describeRef(wire.a, layout, boardKey)} → {describeRef(wire.b, layout, boardKey)}{isError ? ' (overvoltage warning)' : ''}</title>
                <path d={d} className="bench-wire-hit" /><path d={d} className="bench-wire-outline" /><path d={d} stroke={isError ? '#ce493e' : wire.color ?? WIRE_COLORS[index % WIRE_COLORS.length]} className="bench-wire-color" />
                <circle cx={a.x} cy={a.y} r="4" fill={isError ? '#ce493e' : '#3d4445'} /><circle cx={b.x} cy={b.y} r="4" fill={isError ? '#ce493e' : '#3d4445'} />
              </g>;
            })}
            {layout.components.map(part => {
              const isDragging = dragPreview?.id === part.instanceId;
              const isSelected = selectedPart?.instanceId === part.instanceId;
              return <g key={part.instanceId} transform={isDragging ? `translate(${dragPreview.x} ${dragPreview.y})` : undefined} className={isDragging ? 'bench-part-dragging' : undefined} opacity={isDragging ? .75 : 1}><BenchPart part={part} lit={scenario ? !!inspection?.passed && pins[scenario.outputPin] === 1 : lit?.get(part.instanceId) ?? false} selected={isSelected} onSelect={() => { setSelection({ kind: 'part', id: part.instanceId }); setLocated(null); }} />{PARTS.get(part.componentId)?.pins.map(pin => {
              const seated = componentPinPoint(part, pin.id); if (!seated) return null;
              const ghost = legDragPreview?.instanceId === part.instanceId && legDragPreview.pinId === pin.id ? legDragPreview : null;
              return <g key={pin.id}>{ghost && <><line x1={seated.x} y1={seated.y} x2={ghost.x} y2={ghost.y} className="bench-lead-stretch" /><circle cx={ghost.x} cy={ghost.y} r="8" fill="none" stroke="var(--accent)" strokeWidth="2" strokeDasharray="3 2" opacity=".7" /></>}{endpoint({ kind: 'component', instanceId: part.instanceId, pinId: pin.id }, ghost ?? seated)}</g>;
            })}</g>;
            })}
            {placing && placingPoint && <g className="bench-placing-ghost"><BenchPart part={{ instanceId: '__placing__', componentId: placing, x: placingPoint.x, y: placingPoint.y, holes: {} }} lit={false} selected={false} onSelect={() => {}} /></g>}
            {/* Snap target indicators when dragging */}
            {snapTargets.map((target, i) => <g key={i} className="bench-snap-indicator">
              <circle cx={target.x} cy={target.y} r="12" fill="none" stroke="var(--accent)" strokeWidth="2" opacity=".6"><animate attributeName="r" values="10;14;10" dur=".8s" repeatCount="indefinite" /></circle>
              <circle cx={target.x} cy={target.y} r="4" fill="var(--accent)" opacity=".8" />
            </g>)}
            {boardPins.map(pin => { const point = boardPinPoint(boardKey, pin.id); return point ? endpoint({ kind: 'board', pinId: pin.id }, point) : null; })}
            {from && cursor && <>
              <path d={wirePath([from, ...route, cursor])} stroke={color} className="bench-wire-preview" />
              {route.map((bend, i) => <circle key={i} cx={bend.x} cy={bend.y} r="5" fill={color} opacity=".7"><animate attributeName="r" values="5;6;5" dur="1s" repeatCount="indefinite" /></circle>)}
              <circle cx={from.x} cy={from.y} r="6" fill={color} opacity=".85" />
            </>}
          </g>
        </svg>
      </div>
      <div className="bench-hud" role="group" aria-label="Canvas navigation">
        <button type="button" onClick={() => { setMode('wire'); setMessage(pending ? `Connecting ${describeRef(pending, layout, boardKey)} → choose destination.` : 'Select a pin or free hole to start a jumper.'); }} aria-pressed={mode === 'wire'} aria-label="Wire tool" title="Wire tool"><Cursor size={17} /></button>
        <button type="button" onClick={() => { setMode('pan'); setPending(null); setRoute([]); setMessage('Pan mode. Drag the bench to move around; select Wire tool to connect pins.'); }} aria-pressed={mode === 'pan'} aria-label="Pan tool" title="Pan tool or hold Space"><Hand size={18} /></button>
        <span className="bench-hud-divider" />
        <button type="button" onClick={() => zoom(viewRef.current.scale / 1.25)} aria-label="Zoom out"><Minus size={16} /></button>
        <button type="button" className="bench-zoom-value" onClick={() => zoom(1)} title="Reset to 100%" aria-label={`Zoom ${Math.round(view.scale * 100)} percent. Reset to 100 percent.`}>{Math.round(view.scale * 100)}%</button>
        <button type="button" onClick={() => zoom(viewRef.current.scale * 1.25)} aria-label="Zoom in"><Plus size={16} /></button>
        <button type="button" onClick={fit}>Fit circuit</button>
      </div>
      {statusRef && <div className="bench-hover-label" aria-live="off">{describeRef(statusRef, layout, boardKey)}{statusRef.kind === 'breadboard' && <span> · {holeNet(statusRef.pinId)?.startsWith('ae') ? 'a–e' : holeNet(statusRef.pinId)?.startsWith('fj') ? 'f–j' : holeNet(statusRef.pinId)} connected group{occupied.has(statusRef.pinId) ? ' · occupied' : ''}</span>}{statusRef.kind === 'board' && LIVE_PIN_INDEX[boardKey][statusRef.pinId] !== undefined && <span> · {pins[LIVE_PIN_INDEX[boardKey][statusRef.pinId]] ? 'HIGH' : 'LOW'} · {scenario ? 'teaching state' : 'emulated pin'}</span>}</div>}
    </div>
    {explain && <BenchSchematic layout={layout} boardKey={boardKey} selectedPart={selectedPart?.instanceId} selectedWire={selectedWire?.id} onSelectPart={id => setSelection({ kind: 'part', id })} onSelectWire={id => setSelection({ kind: 'wire', id })} />}
    <div className="bench-status" role="status">
      <span className={pending ? 'bench-status-active' : ''}>{message}</span>
      {located && locatedCanAct && (!pending || !samePinRef(pending, located)) && <button ref={connectHere} type="button" className="bench-connect-here" onClick={() => choose(located)}>{locatedSeat ? 'Inspect this lead' : pending ? 'Finish wire here' : 'Start wire here'}</button>}
      {pending && <button type="button" onClick={() => { setPending(null); setRoute([]); setMessage('Jumper cancelled. Select a pin or free hole to start another.'); }}>Cancel wire</button>}
      <div className="bench-wire-palette" role="group" aria-label="Jumper wire color">{WIRE_COLORS.map(value => <button key={value} type="button" style={{ backgroundColor: value }} aria-label={`Use ${['red', 'blue', 'yellow', 'green', 'violet', 'black'][WIRE_COLORS.indexOf(value)]} jumper`} aria-pressed={color === value} onClick={() => { setColor(value); if (selectedWire) publish({ ...layout, wires: layout.wires.map(wire => wire.id === selectedWire.id ? { ...wire, color: value } : wire) }); }} />)}</div>
    </div>
    {safetyWarnings.length > 0 && <div className="bench-safety-warning" role="alert">{safetyWarnings.map(warning => <p key={warning}>{warning}</p>)}</div>}
    {selectedPart && selectedDefinition && <section className="bench-inspector" aria-label="Selected component"><div className="bench-inspector-heading"><strong>{selectedDefinition.name} <span>{selectedPart.instanceId}</span></strong><button type="button" aria-label="Close component inspector" onClick={() => setSelection(null)}><X size={16} /></button></div><div className="bench-inspector-fields">
      {selectedPart.componentId === 'resistor' && <label>Resistance<select aria-label={`Resistance for Resistor ${selectedPart.instanceId}`} value={selectedPart.resistanceOhms ?? ''} onChange={event => updatePart(selectedPart.instanceId, { resistanceOhms: Number(event.target.value) })}><option value="" disabled>Set resistance</option>{[...new Set([...(scenario?.resistanceOptions ?? [100, 220, 330, 470, 1000, 2200, 10000]), ...(selectedPart.resistanceOhms === undefined ? [] : [selectedPart.resistanceOhms])])].sort((a, b) => a - b).map(value => <option key={value} value={value}>{value} Ω</option>)}</select></label>}
      {selectedDefinition.pins.map(pin => <label key={pin.id}>{pin.label}<select aria-label={`Hole for ${selectedPart.instanceId} ${pin.id}`} value={selectedPart.holes?.[pin.id] ?? ''} onChange={event => { const holes = { ...selectedPart.holes }; if (event.target.value) holes[pin.id] = event.target.value; else delete holes[pin.id]; updatePart(selectedPart.instanceId, { holes }); }}><option value="">Not inserted</option>{BREADBOARD_HOLES.map(hole => <option key={hole.id} value={hole.id} disabled={occupied.has(hole.id) && selectedPart.holes?.[pin.id] !== hole.id}>{hole.id}{occupied.has(hole.id) && selectedPart.holes?.[pin.id] !== hole.id ? ' · occupied' : ''}</option>)}</select></label>)}
      {selectedDefinition.pins.length === 2 && <button type="button" onClick={() => { const [a, b] = selectedDefinition.pins; const holes = { ...selectedPart.holes }; const oldA = holes[a.id], oldB = holes[b.id]; delete holes[a.id]; delete holes[b.id]; if (oldA) holes[b.id] = oldA; if (oldB) holes[a.id] = oldB; updatePart(selectedPart.instanceId, { holes }); }}>Swap leads</button>}
      <button type="button" onClick={() => focusPoint(componentCenter(selectedPart), 1.5)}>Focus part</button>
      <button type="button" className="bench-remove" onClick={removeSelection}><Trash size={16} />Remove part</button>
    </div><p>{selectedPart.componentId === 'led' ? 'A / ANODE (+) faces the source; K / CATHODE (−) is the flat-edge side. Inserted leads connect to the five-hole strip beneath them.' : 'A component only connects through its inserted leads or an explicit jumper. Drag the body to reposition; the inspector gives exact placement.'}</p></section>}
    {selectedWire && <section className="bench-inspector bench-jumper-inspector" aria-label="Selected jumper"><span>{describeRef(selectedWire.a, layout, boardKey)} → {describeRef(selectedWire.b, layout, boardKey)}</span><button type="button" onClick={() => publish({ ...layout, wires: layout.wires.map(wire => wire.id === selectedWire.id ? { ...wire, bends: [] } : wire) })}>Straighten</button><button type="button" className="bench-remove" onClick={removeSelection}><Trash size={16} />Remove jumper</button><button type="button" aria-label="Close jumper inspector" onClick={() => setSelection(null)}><X size={16} /></button></section>}
    <div className="bench-footer">
      <span>{scenario ? `Teaching circuit · D${scenario.outputPin} ${pins[scenario.outputPin] ? 'HIGH' : 'LOW'}` : 'Live pin levels · connection model'} · LED current / damage are not simulated.</span>
      <details>
        <summary>How to use the bench</summary>
        <p>+ Parts picks up a new part — click anywhere on the board to drop it; it seats automatically when close to free holes. Drag a part's body to move the whole thing as one piece. Drag a single lead to nudge just that connection into a nearby hole, independent of the rest of the part — a short, deliberate move, not a relocation. Click a pin, then a free socket, to wire two points; click empty bench in between to bend the route. A–e holes at one number share a strip; f–j form another. The center trench separates them. The four rails are separate and each runs continuously end to end on this board. Check the markings on real breadboards: some have split rails. Hover a hole to highlight its connected net. Pinch or Ctrl/⌘ + scroll to zoom. Drag empty space or hold Space to pan. + / − zoom and Home fits the circuit when the canvas is focused. Select a part, lead, or jumper and Delete to remove it; Ctrl/⌘ Z undoes circuit edits. Find a pin locates an endpoint, then offers a keyboard-accessible button to start or finish a wire.</p>
      </details>
      {onButton && <button type="button" disabled={!enabled}
        onPointerDown={event => { if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); press.current = true; onButton(true); }}
        onPointerUp={() => { press.current = false; onButton(false); }}
        onPointerCancel={() => { press.current = false; onButton(false); }}
        onLostPointerCapture={() => { if (press.current) { press.current = false; onButton(false); } }}
        onKeyDown={event => { if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) { event.preventDefault(); press.current = true; onButton(true); } }}
        onKeyUp={event => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); press.current = false; onButton(false); } }}
        onBlur={() => { if (press.current) { press.current = false; onButton(false); } }}>
        Hold {boardKey === 'arduino-uno' ? 'D2' : 'PA0'} button
      </button>}
    </div>
  </div>;
}
