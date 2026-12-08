import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SerialMonitor } from '../SerialMonitor';
import { appendSerialLines, serialDownload } from '../serial-buffer';
import type { SerialLine } from '../serial-buffer';

const hello: SerialLine[] = [{ timeUs: 1_234_000, text: 'Hello' }];

function setup(lines = hello, extra: Partial<React.ComponentProps<typeof SerialMonitor>> = {}) {
  const onSerialCommandChange = vi.fn();
  const onClear = vi.fn();
  const view = render(<SerialMonitor lines={lines} onClear={onClear} onSerialCommandChange={onSerialCommandChange} {...extra} />);
  const input = screen.getByRole('textbox', { name: 'Serial transmit text' });
  const send = (text: string) => {
    fireEvent.change(input, { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  };
  return { ...view, input, send, onSerialCommandChange, onClear };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('SerialMonitor TX', () => {
  it.each([['None', ''], ['NL', '\n'], ['CR', '\r'], ['CR+NL', '\r\n']])('appends %s line ending to TX', (ending, suffix) => {
    const { send, input, onSerialCommandChange } = setup();
    fireEvent.change(screen.getByRole('combobox', { name: 'TX line ending' }), { target: { value: ending } });
    send('test');
    expect(onSerialCommandChange).toHaveBeenCalledExactlyOnceWith(`test${suffix}`);
    expect((input as HTMLInputElement).value).toBe('');
  });

  it('sends on Enter through the same command callback', () => {
    const { input, onSerialCommandChange } = setup();
    fireEvent.change(input, { target: { value: 'ping' } });
    fireEvent.submit(input.closest('form')!);
    expect(onSerialCommandChange).toHaveBeenCalledWith('ping');
  });

  it('cycles history and restores the unfinished draft', () => {
    const { input, send } = setup();
    send('first'); send('second'); send('third');
    fireEvent.change(input, { target: { value: 'unfinished' } });
    const expectValue = (key: string, value: string) => {
      fireEvent.keyDown(input, { key });
      expect((input as HTMLInputElement).value).toBe(value);
    };
    expectValue('ArrowUp', 'third');
    expectValue('ArrowUp', 'second');
    expectValue('ArrowUp', 'first');
    expectValue('ArrowUp', 'first');
    expectValue('ArrowDown', 'second');
    expectValue('ArrowDown', 'third');
    expectValue('ArrowDown', 'unfinished');
  });

  it('retains only the last 20 sent lines', () => {
    const { input, send } = setup();
    for (let index = 0; index < 23; index++) send(`command-${index}`);
    for (let index = 0; index < 25; index++) fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect((input as HTMLInputElement).value).toBe('command-3');
  });

  it('moves lesson shortcuts through the same callback without appending selected endings', () => {
    const { onSerialCommandChange } = setup(hello, { serialCommands: [{ label: 'LED on', char: '1' }], lastSerialCommand: '0' });
    fireEvent.change(screen.getByRole('combobox', { name: 'TX line ending' }), { target: { value: 'CR+NL' } });
    fireEvent.click(screen.getByRole('button', { name: 'LED on' }));
    expect(onSerialCommandChange).toHaveBeenCalledExactlyOnceWith('1');
    expect(screen.getByText('0').tagName).toBe('CODE');
  });

  it('prevents sending before the simulator is ready', () => {
    const { input, onSerialCommandChange } = setup(hello, { disabledReason: 'Run the sketch first.' });
    expect((input as HTMLInputElement).disabled).toBe(true);
    fireEvent.submit(input.closest('form')!);
    expect(onSerialCommandChange).not.toHaveBeenCalled();
    expect(screen.getByText('Run the sketch first.')).toBeTruthy();
  });
});

describe('SerialMonitor RX', () => {
  it('renders aligned ASCII hex without changing the timestamp', () => {
    setup();
    expect(screen.getByText('[1.234 s]')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Raw bytes' }));
    expect(screen.getByText('48 65 6C 6C 6F')).toBeTruthy();
    expect(screen.getByText('[1.234 s]')).toBeTruthy();
    expect(screen.queryByText('Hello')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Raw bytes' }));
    expect(screen.getByText('Hello')).toBeTruthy();
  });

  it('toggles timestamps and CR / NL markers without mutating the buffer', () => {
    setup([{ timeUs: 2000, text: 'Hello\r\n' }]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Line endings' }));
    expect(screen.getByText('Hello␍␊')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Timestamps' }));
    expect(screen.queryByText('[0.002 s]')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Line endings' }));
    expect(screen.getByText('Hello')).toBeTruthy();
  });

  it('changes baud as an indicator only and explains sketch ownership', () => {
    const { onSerialCommandChange } = setup();
    const baud = screen.getByRole('combobox', { name: 'Baud rate' });
    expect(baud.getAttribute('title')).toBe('Simulator baud is set by your sketch via Serial.begin().');
    fireEvent.change(baud, { target: { value: '1000000' } });
    expect((baud as HTMLSelectElement).value).toBe('1000000');
    expect(onSerialCommandChange).not.toHaveBeenCalled();
  });

  it('unpins on scrolling up, does not follow new data, and repins at the bottom', () => {
    const { rerender } = setup();
    const viewport = screen.getByLabelText('UART0 received data');
    Object.defineProperties(viewport, { scrollHeight: { configurable: true, value: 1200 }, clientHeight: { configurable: true, value: 200 } });
    fireEvent.scroll(viewport, { target: { scrollTop: 400 } });
    expect(viewport.dataset.pinned).toBe('false');
    expect(screen.getByRole('button', { name: 'Jump to latest ↓' })).toBeTruthy();
    rerender(<SerialMonitor lines={[...hello, { timeUs: 2_000_000, text: 'next\n' }]} onClear={vi.fn()} />);
    expect(viewport.scrollTop).toBe(400);
    fireEvent.scroll(viewport, { target: { scrollTop: 1000 } });
    expect(viewport.dataset.pinned).toBe('true');
    expect(screen.queryByRole('button', { name: 'Jump to latest ↓' })).toBeNull();
    fireEvent.scroll(viewport, { target: { scrollTop: 0 } });
    fireEvent.click(screen.getByRole('button', { name: 'Jump to latest ↓' }));
    expect(viewport.dataset.pinned).toBe('true');
    expect(viewport.scrollTop).toBe(1200); // jsdom does not clamp to scrollHeight - clientHeight.
  });

  it('virtualizes large buffers and reaches the newest rows after a scroll', () => {
    const lines = Array.from({ length: 10_000 }, (_, index) => ({ timeUs: index * 1000, text: `line-${index}\n` }));
    const { container } = setup(lines);
    expect(container.querySelector('[data-virtualized="true"]')).toBeTruthy();
    expect(container.querySelectorAll('.serial-monitor-line').length).toBeLessThan(50);
    const viewport = screen.getByLabelText('UART0 received data');
    Object.defineProperties(viewport, { scrollHeight: { configurable: true, value: 240_000 }, clientHeight: { configurable: true, value: 240 } });
    fireEvent.scroll(viewport, { target: { scrollTop: 239_760 } });
    expect(screen.getByText('line-9999')).toBeTruthy();
    expect(screen.queryByText('line-0')).toBeNull();
  });

  it('keeps pin state while hidden and resets to latest when cleared', () => {
    const { rerender, onClear } = setup();
    const viewport = screen.getByLabelText('UART0 received data');
    Object.defineProperties(viewport, { scrollHeight: { configurable: true, value: 1000 }, clientHeight: { configurable: true, value: 200 } });
    fireEvent.scroll(viewport, { target: { scrollTop: 10 } });
    rerender(<SerialMonitor lines={hello} onClear={onClear} hidden />);
    rerender(<SerialMonitor lines={hello} onClear={onClear} />);
    expect(viewport.dataset.pinned).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onClear).toHaveBeenCalledOnce();
    expect(viewport.dataset.pinned).toBe('true');
    rerender(<SerialMonitor lines={[]} onClear={onClear} />);
    expect(screen.getByText(/Build & run to start the board/)).toBeTruthy();
  });
});

describe('SerialMonitor downloads', () => {
  it.each([['log', 'serial-monitor.log', 'text/plain;charset=utf-8'], ['bin', 'serial-monitor.bin', 'application/octet-stream']])('downloads %s with the right MIME and filename', (format, filename, mime) => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn((_blob: Blob) => 'blob:test');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    setup();
    fireEvent.change(screen.getByRole('combobox', { name: 'Download format' }), { target: { value: format } });
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(blob.type).toBe(mime);
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toBe(filename);
    expect((click.mock.instances[0] as HTMLAnchorElement).href).toBe('blob:test');
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:test');
  });

  it('exports timestamps in log text and UTF-8 bytes without timestamps in binary', async () => {
    const lines = [{ timeUs: 1234000, text: 'Hello\r\n' }, { timeUs: 2_000_000, text: 'é' }];
    const read = (blob: Blob): Promise<string | ArrayBuffer | null> => new Promise(resolve => {
      const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsText(blob);
    });
    expect(await read(serialDownload(lines, 'log').blob)).toBe('[1.234 s] Hello\r\n[2.000 s] é');
    expect(await read(serialDownload(lines, 'bin').blob)).toBe('Hello\r\né');
    expect(serialDownload(lines, 'bin').blob.size).toBe(9);
  });

  it('shows an actionable download failure and disables empty downloads', () => {
    const { rerender } = setup();
    vi.stubGlobal('URL', { createObjectURL: () => { throw new Error('blocked'); } });
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Try downloading/);
    rerender(<SerialMonitor lines={[]} onClear={vi.fn()} />);
    expect((screen.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('serial line stream', () => {
  it('preserves event simulation timestamps and joins partial lines / split CR+NL', () => {
    let lines = appendSerialLines([], [{ timeUs: 1000, text: 'Hel' }]);
    lines = appendSerialLines(lines, [{ timeUs: 2000, text: 'lo\r' }]);
    lines = appendSerialLines(lines, [{ timeUs: 3000, text: '\nnext\nlast' }]);
    expect(lines).toEqual([{ timeUs: 1000, text: 'Hello\r\n' }, { timeUs: 3000, text: 'next\n' }, { timeUs: 3000, text: 'last' }]);
  });

  it('bounds large scrollback while retaining the current tail', () => {
    const lines = appendSerialLines([], [{ timeUs: 0, text: 'x\n'.repeat(50_005) }]);
    expect(lines).toHaveLength(50_000);
    expect(lines.at(-1)?.text).toBe('x\n');
    const unbroken = appendSerialLines([], [{ timeUs: 10, text: 'x'.repeat(2_000_100) }]);
    expect(unbroken[0].text.length).toBe(2_000_000);
  });
});
