import { useEffect, useRef } from 'react';
import { X } from '@phosphor-icons/react';
import './shortcut-help.css';

const groups = [
  { title: 'Go anywhere', bindings: [['g h', 'Home'], ['g c', 'Course'], ['g p', 'Projects'], ['g d', 'Daily challenge']] },
  { title: 'Lesson workbench', bindings: [['r', 'Build & Run'], ['.', 'Open Serial monitor'], ['[', 'Previous step'], [']', 'Next step']] },
  { title: 'Help & overlays', bindings: [['?', 'Keyboard shortcuts'], ['Esc', 'Close overlay']] },
];

export function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    // Native modal dialogs make the rest of the page inert and contain focus.
    element?.showModal();
    closeButton.current?.focus();
    return () => {
      element?.close();
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  return <dialog ref={dialog} className="academy-shortcut-help" aria-labelledby="shortcut-help-title" aria-describedby="shortcut-help-description"
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
      // The close button is the only interactive element. Keep Tab/Shift+Tab
      // inside even in environments without native dialog focus containment.
      if (event.key === 'Tab') { event.preventDefault(); closeButton.current?.focus(); }
    }}>
    <div className="academy-shortcut-body">
      <button ref={closeButton} className="icon-button academy-shortcut-close" aria-label="Close keyboard shortcuts" onClick={onClose}><X size={18} /></button>
      <h2 id="shortcut-help-title">Keyboard shortcuts</h2>
      <p id="shortcut-help-description">Available when you’re not typing or editing code. For “g” shortcuts, press the keys in order within 1.5 seconds.</p>
      {groups.map(group => <section key={group.title} aria-label={group.title}>
        <h3>{group.title}</h3>
        <dl>{group.bindings.map(([keys, label]) => <div key={keys}><dt>{label}</dt><dd>{keys.split(' ').map((key, index) => <span key={index}>{index > 0 && <span className="academy-shortcut-then"> then </span>}<kbd>{key}</kbd></span>)}</dd></div>)}</dl>
      </section>)}
    </div>
  </dialog>;
}
