/** The current trace contract carries decoded UART text, not the original bytes. */
export type SerialLine = { timeUs: number; text: string };
export type SerialChunk = SerialLine;
const MAX_LINES = 50_000;
const MAX_CHARACTERS = 2_000_000;

/** Join partial lines across frames, including CR+NL split between two frames.
 * A line is timestamped at the first chunk containing it, never wall-clock time. */
export function appendSerialLines(previous: readonly SerialLine[], chunks: readonly SerialChunk[]): SerialLine[] {
  const lines = previous.slice();
  for (const chunk of chunks) {
    if (!chunk.text) continue;
    let text = chunk.text;
    let timeUs = chunk.timeUs;
    const tail = lines.at(-1);
    if (tail && !tail.text.endsWith('\n') && (!tail.text.endsWith('\r') || text.startsWith('\n'))) {
      lines.pop();
      text = tail.text + text;
      timeUs = tail.timeUs;
    }
    const parts = text.match(/[^\r\n]*(?:\r\n|\r|\n|$)/g) ?? [];
    let first = true;
    for (const part of parts) {
      if (!part) continue;
      lines.push({ timeUs: first ? timeUs : chunk.timeUs, text: part });
      first = false;
    }
  }
  let start = Math.max(0, lines.length - MAX_LINES);
  let characters = 0;
  for (let index = lines.length - 1; index >= start; index--) {
    characters += lines[index].text.length;
    if (characters > MAX_CHARACTERS) { start = index + 1; break; }
  }
  // A firmware loop with no newline must also have a bounded buffer.
  if (start === lines.length && lines.length) {
    const last = lines[lines.length - 1];
    return [{ ...last, text: last.text.slice(-MAX_CHARACTERS) }];
  }
  return start ? lines.slice(start) : lines;
}

export function serialTimestamp(timeUs: number): string {
  return `[${(timeUs / 1_000_000).toFixed(3)} s]`;
}

/** Format the UTF-8 re-encoding of already-decoded text as hex, not guaranteed original wire bytes.
 * Byte sequences that could not be decoded upstream are unrecoverable here. */
export function serialHex(text: string): string {
  return Array.from(new TextEncoder().encode(text), byte => byte.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

export const SERIAL_LINE_ENDINGS = { None: '', NL: '\n', CR: '\r', 'CR+NL': '\r\n' } as const;
export type SerialLineEnding = keyof typeof SERIAL_LINE_ENDINGS;

/** Export decoded text as a timestamped log or its UTF-8 re-encoding as binary.
 * Binary output is not guaranteed to preserve original wire bytes; byte sequences
 * that could not be decoded upstream are unrecoverable here. */
export function serialDownload(lines: readonly SerialLine[], format: 'log' | 'bin'): { blob: Blob; filename: string } {
  if (format === 'bin') {
    return { blob: new Blob([new TextEncoder().encode(lines.map(line => line.text).join(''))], { type: 'application/octet-stream' }), filename: 'serial-monitor.bin' };
  }
  return {
    blob: new Blob([lines.map(line => `${serialTimestamp(line.timeUs)} ${line.text}`).join('')], { type: 'text/plain;charset=utf-8' }),
    filename: 'serial-monitor.log',
  };
}
