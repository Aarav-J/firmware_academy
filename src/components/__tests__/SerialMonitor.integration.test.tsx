import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../App';
import type { SimulatorMessage, TraceEvent } from '../../contracts';

vi.mock('@uiw/react-codemirror', () => ({ default: () => <div>Source editor</div> }));
vi.mock('../../environment-catalog', () => ({ useEnvironmentCatalog: () => ({
  profiles: [{ id: 'arduino-uno', name: 'Arduino', board: 'Uno', available: true, files: [{ path: 'sketch.ino', content: 'void setup() {} void loop() {}', editable: true }] }],
  health: null, error: '',
}) }));
vi.mock('../Breadboard', () => ({ Breadboard: () => null }));
vi.mock('../HardwarePanel', () => ({ HardwarePanel: () => null }));
vi.mock('../LogicAnalyzer', () => ({ LogicAnalyzer: () => null }));
vi.mock('../SavedProjectsPanel', () => ({ SavedProjectsPanel: () => null }));

class FakeWorker {
  static current: FakeWorker;
  onmessage?: (event: { data: SimulatorMessage }) => void;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() { FakeWorker.current = this; }
  emit(data: SimulatorMessage) { act(() => this.onmessage?.({ data })); }
  frame(timeUs: number, events: TraceEvent[] = []) { this.emit({ type: 'frame', timeUs, events, pins: Array(80).fill(0) }); }
}

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function setup() {
  render(<App project={{ id: 'serial-test', name: 'Serial test', profileId: 'arduino-uno' }} darkMode={false} />);
  const worker = FakeWorker.current;
  worker.emit({ type: 'state', state: 'ready', timeUs: 0 });
  worker.emit({ type: 'state', state: 'running', timeUs: 0 });
  return worker;
}

describe('workbench serial monitor integration', () => {
  it('paces every text / line-ending byte through the existing worker command in simulation time', () => {
    const worker = setup();
    fireEvent.change(screen.getByRole('combobox', { name: 'TX line ending' }), { target: { value: 'CR+NL' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Serial transmit text' }), { target: { value: 'AB' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(worker.postMessage.mock.calls.map(([command]) => command)).toEqual([{ type: 'serial', byte: 65 }]);
    worker.frame(10_000);
    expect(worker.postMessage).toHaveBeenCalledTimes(1);
    worker.frame(20_000); worker.frame(40_000); worker.frame(60_000);
    expect(worker.postMessage.mock.calls.map(([command]) => command)).toEqual([
      { type: 'serial', byte: 65 }, { type: 'serial', byte: 66 }, { type: 'serial', byte: 13 }, { type: 'serial', byte: 10 },
    ]);
  });

  it('uses UART event time, ignores other ports, and clears RX / pending TX on reset', () => {
    const worker = setup();
    worker.frame(100_000, [{ type: 'uart_tx', port: 0, timeUs: 42_000, text: 'Hello\r\n' }, { type: 'uart_tx', port: 1, timeUs: 45_000, text: 'other port' }]);
    expect(screen.getByText('Hello')).toBeTruthy();
    expect(screen.getByText('[0.042 s]')).toBeTruthy();
    expect(screen.queryByText('other port')).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: 'Serial transmit text' }), { target: { value: 'queued' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset simulation' }));
    expect(screen.queryByText('Hello')).toBeNull();
    worker.postMessage.mockClear();
    worker.frame(200_000);
    expect(worker.postMessage).not.toHaveBeenCalled();
  });
});
