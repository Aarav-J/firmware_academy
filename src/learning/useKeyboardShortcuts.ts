import { useEffect, useRef } from 'react';

export type ShortcutBindings = Record<string, (() => void) | undefined>;
const CHORD_WINDOW_MS = 1500;

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), .cm-editor');
}

/** Space-separated bindings are chords (for example, `g h`). Modified keys
 * and editor input belong to the browser/editor, never to global shortcuts. */
export function useKeyboardShortcuts(bindings: ShortcutBindings) {
  const current = useRef(bindings);
  current.current = bindings;

  useEffect(() => {
    let prefix = '';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reset = () => { prefix = ''; clearTimeout(timer); };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target) || isTyping(document.activeElement)) {
        reset();
        return;
      }
      // Shift is meaningful for punctuation such as ?, not letter shortcuts.
      if (event.key === 'Shift') return;
      if (event.shiftKey && /^[a-z]$/i.test(event.key)) { reset(); return; }
      const key = event.key === 'Esc' ? 'Escape' : event.key;
      // Dialogs own keyboard input, including future modals not represented in
      // LearningApp state. Keep Escape available for overlay dismissal.
      if (key !== 'Escape' && document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]:not([hidden]):not([aria-hidden="true"])')) {
        reset();
        return;
      }
      const candidate = prefix ? `${prefix} ${key}` : key;
      const active = current.current;
      const binding = active[candidate];
      if (binding) {
        reset();
        event.preventDefault();
        binding();
        return;
      }
      reset();
      // An unrelated key cancels a chord, but may start a fresh one.
      const next = Object.keys(active).some(sequence => active[sequence] && sequence.startsWith(`${candidate} `)) ? candidate : key;
      if (Object.keys(active).some(sequence => active[sequence] && sequence.startsWith(`${next} `))) {
        prefix = next;
        event.preventDefault();
        timer = setTimeout(reset, CHORD_WINDOW_MS);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', reset);
    document.addEventListener('focusin', reset);
    return () => {
      reset();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', reset);
      document.removeEventListener('focusin', reset);
    };
  }, []);
}
