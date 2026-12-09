import { memo, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { SERIAL_LINE_ENDINGS, serialDownload, serialHex, serialTimestamp } from './serial-buffer';
import type { SerialLine, SerialLineEnding } from './serial-buffer';
import './serial-monitor.css';

export type SerialMonitorProps = {
  lines: readonly SerialLine[];
  onClear: () => void;
  onSerialCommandChange?: (command: string) => void;
  serialCommands?: { label: string; char: string }[];
  lastSerialCommand?: string;
  disabledReason?: string;
  hidden?: boolean;
  port?: number;
};

const ROW_HEIGHT = 24;
const OVERSCAN = 8;
const BYTE_NOTE = 'UTF-8 bytes reconstructed from simulator text. Bytes discarded by the simulator decoder cannot be recovered.';
const BAUD_NOTE = 'Simulator baud is set by your sketch via Serial.begin().';

export const SerialMonitor = memo(function SerialMonitor({ lines, onClear, onSerialCommandChange, serialCommands, lastSerialCommand, disabledReason, hidden = false, port = 0 }: SerialMonitorProps) {
  const id = useId();
  const viewport = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const [pinned, setPinned] = useState(true);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(175);
  const [timestamps, setTimestamps] = useState(true);
  const [raw, setRaw] = useState(false);
  const [endings, setEndings] = useState(false);
  const [baud, setBaud] = useState('115200');
  const [ending, setEnding] = useState<SerialLineEnding>('None');
  const [draft, setDraft] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const historyIndex = useRef<number | null>(null);
  const savedDraft = useRef('');
  const [format, setFormat] = useState<'log' | 'bin'>('log');
  const [downloadError, setDownloadError] = useState('');
  const disabled = !!disabledReason || !onSerialCommandChange;

  function jumpToLatest() {
    pinnedRef.current = true;
    setPinned(true);
    const element = viewport.current;
    if (element) {
      element.scrollTop = element.scrollHeight;
      setScrollTop(element.scrollTop);
    }
  }

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || hidden) return;
    const measure = () => {
      setViewportHeight(element.clientHeight || 175);
      if (pinnedRef.current) jumpToLatest();
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hidden]);

  useLayoutEffect(() => {
    if (hidden) return;
    if (!lines.length || pinnedRef.current) jumpToLatest();
    else if (viewport.current) setScrollTop(viewport.current.scrollTop);
  }, [lines, hidden, raw, endings, timestamps]);

  function send(text: string, lineEnding = ending) {
    if (disabled || !text) return;
    onSerialCommandChange?.(text + SERIAL_LINE_ENDINGS[lineEnding]);
    setHistory(previous => [...previous, text].slice(-20));
    historyIndex.current = null;
    savedDraft.current = '';
    setDraft('');
  }

  function recall(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !['ArrowUp', 'ArrowDown'].includes(event.key) || !history.length) return;
    event.preventDefault();
    if (historyIndex.current === null) {
      if (event.key === 'ArrowDown') return;
      savedDraft.current = draft;
      historyIndex.current = history.length - 1;
    } else {
      historyIndex.current = Math.max(0, historyIndex.current + (event.key === 'ArrowUp' ? -1 : 1));
    }
    if (historyIndex.current >= history.length) {
      historyIndex.current = null;
      setDraft(savedDraft.current);
    } else setDraft(history[historyIndex.current]);
  }

  function download() {
    let url: string | undefined;
    try {
      const { blob, filename } = serialDownload(lines, format);
      url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setDownloadError('');
    } catch {
      setDownloadError('Download failed. Try downloading the buffer again.');
    } finally {
      if (url) { const objectUrl = url; setTimeout(() => URL.revokeObjectURL(objectUrl), 1000); }
    }
  }

  const timestampWidth = `${Math.max(11, serialTimestamp(lines.at(-1)?.timeUs ?? 0).length + 1)}ch`;
  const virtual = lines.length > 5000;
  const start = virtual ? Math.max(0, Math.min(lines.length - 1, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)) : 0;
  const end = virtual ? Math.min(lines.length, start + Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2) : lines.length;

  return <section id="serial-output" className="serial-monitor" role="tabpanel" aria-labelledby="serial-tab" hidden={hidden}>
    <div className="serial-monitor-options" aria-label="Serial monitor settings">
      <label title={BAUD_NOTE}>Baud <select aria-label="Baud rate" title={BAUD_NOTE} value={baud} onChange={event => setBaud(event.target.value)}>
        {[9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600, 1_000_000].map(rate => <option key={rate} value={rate}>{rate}</option>)}
      </select></label>
      <label><input type="checkbox" checked={timestamps} onChange={event => setTimestamps(event.target.checked)} />Timestamps</label>
      <label title={BYTE_NOTE}><input type="checkbox" checked={raw} onChange={event => setRaw(event.target.checked)} />Raw bytes</label>
      <label><input type="checkbox" checked={endings} onChange={event => setEndings(event.target.checked)} />Line endings</label>
      <div className="serial-monitor-download">
        <select aria-label="Download format" title={format === 'bin' ? BYTE_NOTE : 'Simulation timestamps are always included in logs.'} value={format} onChange={event => setFormat(event.target.value as 'log' | 'bin')}>
          <option value="log">Log (.log)</option><option value="bin">Raw (.bin)</option>
        </select>
        <button type="button" className="text-button" disabled={!lines.length} onClick={download}>Download</button>
        <button type="button" className="text-button" onClick={() => { onClear(); jumpToLatest(); }}>Clear</button>
      </div>
    </div>
    <div className="serial-monitor-rx">
      <div ref={viewport} className="serial-monitor-viewport" aria-label={`UART${port} received data`} tabIndex={0} data-pinned={pinned} onScroll={event => {
        const element = event.currentTarget;
        const atBottom = element.scrollHeight - element.clientHeight - element.scrollTop <= 4;
        pinnedRef.current = atBottom;
        setPinned(atBottom);
        setScrollTop(element.scrollTop);
      }}>
        {!lines.length ? <p className="serial-monitor-empty">Actual UART{port} output from your firmware appears here.<br />Build & run to start the board.<br /><small>Tip: press Run to start the board.</small></p> : <div className="serial-monitor-lines" data-virtualized={virtual}>
          {virtual && <div aria-hidden="true" style={{ height: start * ROW_HEIGHT }} />}
          {lines.slice(start, end).map((line, index) => <div className="serial-monitor-line" key={start + index}>
            {timestamps && <span className="serial-monitor-timestamp" style={{ width: timestampWidth }}>{serialTimestamp(line.timeUs)} </span>}
            <span>{raw ? serialHex(line.text) : endings ? line.text.replace(/\r/g, '␍').replace(/\n/g, '␊') : line.text.replace(/[\r\n]/g, '')}{raw && endings && <span className="serial-monitor-timestamp"> {line.text.match(/[\r\n]+$/)?.[0].replace(/\r/g, '␍').replace(/\n/g, '␊')}</span>}</span>
          </div>)}
          {virtual && <div aria-hidden="true" style={{ height: (lines.length - end) * ROW_HEIGHT }} />}
        </div>}
      </div>
      {!pinned && <button type="button" className="serial-monitor-jump" onClick={jumpToLatest}>Jump to latest ↓</button>}
    </div>
    <form className="serial-monitor-tx" onSubmit={event => { event.preventDefault(); send(draft); }}>
      <label htmlFor={`${id}-tx`}>TX</label>
      <input id={`${id}-tx`} aria-label="Serial transmit text" aria-describedby={`${id}-hint`} type="text" autoComplete="off" spellCheck={false} value={draft} disabled={disabled} placeholder="Send to firmware" maxLength={1024} onChange={event => { setDraft(event.target.value); historyIndex.current = null; }} onKeyDown={recall} />
      <select aria-label="TX line ending" value={ending} onChange={event => setEnding(event.target.value as SerialLineEnding)}>
        {Object.keys(SERIAL_LINE_ENDINGS).map(value => <option key={value}>{value}</option>)}
      </select>
      <button type="submit" className="secondary-button" disabled={disabled || !draft}>Send</button>
    </form>
    {serialCommands?.length ? <div className="serial-monitor-presets" aria-label="Lesson serial commands">
      {serialCommands.map(command => <button key={command.char} type="button" className="text-button" disabled={disabled} onClick={() => send(command.char, 'None')}>{command.label}</button>)}
    </div> : null}
    <p id={`${id}-hint`} className="serial-monitor-hint">{disabledReason || (!onSerialCommandChange ? 'Serial TX is unavailable for this target.' : '↑ / ↓ recalls 20 sends. TX is paced in simulation time.')} {lastSerialCommand && <>Last command: <code>{lastSerialCommand}</code></>}</p>
    {downloadError && <p className="serial-monitor-error" role="alert">{downloadError}</p>}
  </section>;
});
