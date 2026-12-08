import { useMemo } from 'react';
import type { HardwareDiagram } from './types';
import './hardware-diagrams.css';

const UNO_PINS = new Map([
  ['D13', { x: 492, y: 64 }], ['D12', { x: 462, y: 64 }], ['D11', { x: 432, y: 64 }], ['D10', { x: 402, y: 64 }], ['D9', { x: 372, y: 64 }], ['D8', { x: 342, y: 64 }],
  ['D7', { x: 292, y: 64 }], ['D6', { x: 262, y: 64 }], ['D5', { x: 232, y: 64 }], ['D4', { x: 202, y: 64 }], ['D3', { x: 172, y: 64 }], ['D2', { x: 142, y: 64 }],
  ['GND', { x: 572, y: 64 }], ['5V', { x: 92, y: 236 }], ['A0', { x: 222, y: 236 }], ['A1', { x: 252, y: 236 }],
]);

const BREADBOARD = {
  x: 120,
  y: 310,
  colGap: 18,
  rowGap: 18,
  cols: 24,
  topY: 342,
  bottomY: 456,
};

const COLORS = ['#ef4444', '#22c55e', '#f59e0b', '#38bdf8', '#a78bfa', '#f97316', '#14b8a6'];

function boardPoint(pin: string) {
  return UNO_PINS.get(pin) ?? { x: 320, y: 150 };
}

function breadPoint(node: string) {
  const match = /^([a-j])(\d{1,2})$/.exec(node);
  if (!match) return { x: BREADBOARD.x, y: BREADBOARD.topY };
  const row = match[1];
  const col = Math.max(1, Math.min(BREADBOARD.cols, Number(match[2])));
  const x = BREADBOARD.x + (col - 1) * BREADBOARD.colGap;
  const topRows = ['a', 'b', 'c', 'd', 'e'];
  const bottomRows = ['f', 'g', 'h', 'i', 'j'];
  const topIndex = topRows.indexOf(row);
  const bottomIndex = bottomRows.indexOf(row);
  if (topIndex >= 0) return { x, y: BREADBOARD.topY + topIndex * 12 };
  if (bottomIndex >= 0) return { x, y: BREADBOARD.bottomY + bottomIndex * 12 };
  return { x, y: BREADBOARD.topY };
}

function pointFor(node: string) {
  if (node.startsWith('UNO:')) return boardPoint(node.slice(4));
  if (node.startsWith('BB:')) return breadPoint(node.slice(3));
  return boardPoint(node);
}

function normalizeBreadNode(node: string) {
  return node.startsWith('BB:') ? node.slice(3) : node;
}

function stripKey(node: string) {
  const normalized = normalizeBreadNode(node);
  const match = /^([a-j])(\d{1,2})$/.exec(normalized);
  if (!match) return null;
  const row = match[1];
  const side = ['a', 'b', 'c', 'd', 'e'].includes(row) ? 'top' : 'bottom';
  return `${side}:${match[2]}`;
}

function stripPoints(key: string) {
  const [side, column] = key.split(':');
  const rows = side === 'top' ? ['a', 'b', 'c', 'd', 'e'] : ['f', 'g', 'h', 'i', 'j'];
  return rows.map(row => breadPoint(`${row}${column}`));
}

function wirePath(from: string, to: string, bend = true) {
  const a = pointFor(from);
  const b = pointFor(to);
  if (!bend) return `M${a.x} ${a.y}L${b.x} ${b.y}`;
  const fromBoard = from.startsWith('UNO:');
  const toBoard = to.startsWith('UNO:');
  if (fromBoard !== toBoard) {
    const board = fromBoard ? a : b;
    const bread = fromBoard ? b : a;
    const busY = board.y < 150 ? 278 : 276;
    return `M${board.x} ${board.y}V${busY}H${bread.x}V${bread.y}`;
  }
  const midY = Math.min(a.y, b.y) - 26;
  return `M${a.x} ${a.y}V${midY}H${b.x}V${b.y}`;
}

function jumperRailPath(from: string, to: string) {
  const a = breadPoint(from);
  const b = breadPoint(to);
  const railY = Math.min(a.y, b.y) - 18;
  return `M${a.x} ${a.y}V${railY}H${b.x}V${b.y}`;
}

function Breadboard() {
  const columns = Array.from({ length: BREADBOARD.cols }, (_, index) => index + 1);
  const rowsTop = ['a', 'b', 'c', 'd', 'e'];
  const rowsBottom = ['f', 'g', 'h', 'i', 'j'];
  return <g className="hd-breadboard">
    <rect x="82" y="292" width="510" height="276" rx="22" />
    <rect x="100" y="312" width="474" height="236" rx="10" className="hd-breadboard-inner" />
    <rect x="105" y="424" width="464" height="18" rx="6" className="hd-trench" />
    <path d="M112 320H562M112 540H562" className="hd-rail-line" />
    {columns.map(col => <g key={col}>
      {rowsTop.map(row => {
        const p = breadPoint(`${row}${col}`);
        return <circle key={`${row}${col}`} cx={p.x} cy={p.y} r="3.2" />;
      })}
      {rowsBottom.map(row => {
        const p = breadPoint(`${row}${col}`);
        return <circle key={`${row}${col}`} cx={p.x} cy={p.y} r="3.2" />;
      })}
    </g>)}
    {[1, 5, 10, 15, 20, 24].map(col => <text key={col} x={BREADBOARD.x + (col - 1) * BREADBOARD.colGap} y="532" textAnchor="middle">{col}</text>)}
  </g>;
}

function UnoBoard() {
  const digital = ['D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2'];
  return <g className="hd-uno">
    <rect x="52" y="28" width="560" height="230" rx="24" />
    <rect x="80" y="54" width="125" height="72" rx="10" className="hd-usb" />
    <rect x="255" y="116" width="126" height="72" rx="8" className="hd-chip" />
    <text x="318" y="156" textAnchor="middle">ATmega328P</text>
    <text x="84" y="206">Arduino Uno</text>
    {digital.map(pin => {
      const p = boardPoint(pin);
      return <g key={pin} className="hd-pin"><circle cx={p.x} cy={p.y} r="7" /><text x={p.x} y={p.y - 16} textAnchor="middle">{pin}</text></g>;
    })}
    {['GND', '5V', 'A0', 'A1'].map(pin => {
      const p = boardPoint(pin);
      return <g key={pin} className="hd-pin"><circle cx={p.x} cy={p.y} r="7" /><text x={p.x} y={p.y + 24} textAnchor="middle">{pin}</text></g>;
    })}
    <circle cx="492" cy="126" r="12" className="hd-onboard-led" />
    <text x="492" y="154" textAnchor="middle">L</text>
  </g>;
}

function UsedStrip({ strip }: { strip: string }) {
  const points = stripPoints(strip);
  if (!points.length) return null;
  const first = points[0], last = points[points.length - 1];
  return <g className="hd-strip-highlight">
    <path d={`M${first.x} ${first.y}L${last.x} ${last.y}`} />
    {points.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r="5" />)}
  </g>;
}

function LedPart({ at, color = 'green', label }: { at: string; color?: string; label?: string }) {
  const p = breadPoint(at);
  const anode = p;
  const cathode = { x: p.x + BREADBOARD.colGap, y: p.y + 48 };
  return <g className={`hd-led hd-led-${color}`}>
    <path d={`M${p.x + 9} ${p.y - 50}C${p.x + 22} ${p.y - 50} ${p.x + 31} ${p.y - 39} ${p.x + 31} ${p.y - 26}V${p.y - 13}H${p.x - 13}V${p.y - 26}C${p.x - 13} ${p.y - 39} ${p.x - 4} ${p.y - 50} ${p.x + 9} ${p.y - 50}Z`} />
    <path d={`M${p.x} ${p.y - 13}V${anode.y}M${p.x + BREADBOARD.colGap} ${p.y - 13}V${cathode.y}`} className="hd-leads" />
    <circle cx={anode.x} cy={anode.y} r="5" className="hd-part-socket" />
    <circle cx={cathode.x} cy={cathode.y} r="5" className="hd-part-socket" />
    <text className="hd-leg-label" x={anode.x - 12} y={anode.y + 18} textAnchor="middle">ANODE</text>
    <text className="hd-leg-label" x={cathode.x + 14} y={cathode.y + 18} textAnchor="middle">CATHODE</text>
    {label && <text x={p.x + 9} y={p.y - 60} textAnchor="middle">{label}</text>}
  </g>;
} 

function ResistorPart({ from, to, label = '220Ω' }: { from: string; to: string; label?: string }) {
  const a = breadPoint(from);
  const b = breadPoint(to);
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y) - 7;
  const width = Math.max(42, Math.abs(a.x - b.x));
  return <g className="hd-resistor">
    <path d={`M${a.x} ${a.y}H${x + width * 0.25}l7 -10l14 20l14 -20l14 20l7 -10H${b.x}`} />
    <text x={x + width / 2} y={y - 7} textAnchor="middle">{label}</text>
  </g>;
}

function ButtonPart({ at, label = 'Button' }: { at: string; label?: string }) {
  const p = breadPoint(at);
  const leftTop = p;
  const rightTop = { x: p.x + BREADBOARD.colGap * 2, y: p.y };
  const leftBottom = breadPoint(`f${Math.round((p.x - BREADBOARD.x) / BREADBOARD.colGap) + 1}`);
  const rightBottom = { x: leftBottom.x + BREADBOARD.colGap * 2, y: leftBottom.y };
  return <g className="hd-button">
    <rect x={p.x - 20} y={p.y - 20} width={BREADBOARD.colGap * 2 + 40} height="142" rx="12" />
    <circle cx={p.x + BREADBOARD.colGap} cy={p.y + 53} r="16" />
    <path d={`M${leftTop.x} ${leftTop.y}V${p.y + 24}M${rightTop.x} ${rightTop.y}V${p.y + 24}M${leftBottom.x} ${leftBottom.y}V${p.y + 82}M${rightBottom.x} ${rightBottom.y}V${p.y + 82}`} className="hd-leads" />
    {[leftTop, rightTop, leftBottom, rightBottom].map((point, index) => <circle key={index} cx={point.x} cy={point.y} r="5" className="hd-part-socket" />)}
    <text className="hd-leg-label" x={leftTop.x - 8} y={leftTop.y - 10} textAnchor="middle">D2</text>
    <text className="hd-leg-label" x={rightBottom.x + 8} y={rightBottom.y + 18} textAnchor="middle">GND</text>
    <text x={p.x + BREADBOARD.colGap} y={p.y - 31} textAnchor="middle">{label}</text>
  </g>;
}

function PotPart({ at, label = '10k pot' }: { at: string; label?: string }) {
  const p = breadPoint(at);
  return <g className="hd-pot" transform={`translate(${p.x - 26} ${p.y - 44})`}>
    <circle cx="26" cy="26" r="24" />
    <path d="M26 26L42 12" />
    <path d="M10 52V70M26 52V70M42 52V70" className="hd-leads" />
    <text x="26" y="-8" textAnchor="middle">{label}</text>
  </g>;
}

export function HardwareDiagramView({ diagram }: { diagram: HardwareDiagram }) {
  const wires = useMemo(() => diagram.wires.map((wire, index) => ({ ...wire, color: wire.color ?? COLORS[index % COLORS.length] })), [diagram.wires]);
  const usedStrips = useMemo(() => {
    const nodes: string[] = [];
    for (const wire of diagram.wires) nodes.push(wire.from, wire.to);
    for (const part of diagram.parts) {
      if (part.kind === 'resistor') nodes.push(part.from, part.to);
      if (part.kind === 'led') {
        const p = normalizeBreadNode(part.at);
        const match = /^([a-j])(\d{1,2})$/.exec(p);
        if (match) nodes.push(p, `j${Number(match[2]) + 1}`);
      }
      if (part.kind === 'button') {
        const p = normalizeBreadNode(part.at);
        const match = /^([a-j])(\d{1,2})$/.exec(p);
        if (match) nodes.push(p, `e${Number(match[2]) + 2}`, `f${match[2]}`, `f${Number(match[2]) + 2}`);
      }
      if (part.kind === 'pot') {
        const p = normalizeBreadNode(part.at);
        const match = /^([a-j])(\d{1,2})$/.exec(p);
        if (match) nodes.push(`f${Number(match[2]) - 1}`, `f${match[2]}`, `f${Number(match[2]) + 1}`);
      }
    }
    return [...new Set(nodes.map(stripKey).filter(Boolean) as string[])];
  }, [diagram]);
  return <section className="hd-card" aria-label={`${diagram.title} hardware wiring`}>
    <div className="hd-header"><div><span>Hardware path</span><h3>{diagram.title}</h3></div><p>{diagram.caption}</p></div>
    <figure className="hd-stage">
      <svg viewBox="0 0 680 600" role="img" aria-label={diagram.title}>
        <UnoBoard />
        <Breadboard />
        {usedStrips.map(strip => <UsedStrip key={strip} strip={strip} />)}
        {wires.map((wire, index) => <path key={index} d={wirePath(wire.from, wire.to, wire.bend !== false)} className={`hd-wire${!wire.from.startsWith('UNO:') && !wire.to.startsWith('UNO:') ? ' hd-wire-jumper' : ''}`} style={{ stroke: wire.color }} />)}
        {diagram.parts.map(part => {
          if (part.kind === 'led') return <LedPart key={part.id} at={part.at} color={part.color} label={part.label} />;
          if (part.kind === 'resistor') return <ResistorPart key={part.id} from={part.from} to={part.to} label={part.label} />;
          if (part.kind === 'button') return <ButtonPart key={part.id} at={part.at} label={part.label} />;
          if (part.kind === 'pot') return <PotPart key={part.id} at={part.at} label={part.label} />;
          return null;
        })}
        {wires.flatMap((wire, index) => [wire.from, wire.to].map((node, side) => {
          const p = pointFor(node);
          return <circle key={`${index}-${side}`} cx={p.x} cy={p.y} r="5.5" className="hd-node" style={{ fill: wire.color }} />;
        }))}
      </svg>
    </figure>
    {diagram.paths?.length ? <div className="hd-paths">{diagram.paths.map((path, index) => <div key={index}><strong>{path.label}</strong><span>{path.nodes.map((node, nodeIndex) => <span key={`${node}-${nodeIndex}`}><code>{node}</code>{nodeIndex < path.nodes.length - 1 && <b>→</b>}</span>)}</span></div>)}</div> : null}
    {diagram.connections?.length ? <table className="hd-pin-table"><thead><tr><th>Signal</th><th>From</th><th>To</th><th>Note</th></tr></thead><tbody>{diagram.connections.map((connection, index) => <tr key={index}><td><span className="hd-pin-tag">{connection.signal}</span></td><td>{connection.from}</td><td>{connection.to}</td><td>{connection.note ?? '—'}</td></tr>)}</tbody></table> : null}
    <ol className="hd-steps">{diagram.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
    {diagram.notes?.length ? <div className="hd-notes">{diagram.notes.map((note, index) => <p key={index}>{note}</p>)}</div> : null}
  </section>;
}
