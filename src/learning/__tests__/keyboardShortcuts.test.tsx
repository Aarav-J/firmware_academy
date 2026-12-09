import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LearningApp from '../LearningApp';
import { useKeyboardShortcuts } from '../useKeyboardShortcuts';
import { arduinoCourse } from '../course';
import { courseLessons } from '../progress';
import { createProject } from '../projects';

const auth = vi.hoisted(() => ({ signedIn: true }));
const workbench = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../auth', () => ({
  AUTH_RETURN_HASH_KEY: 'test:auth-return', supabaseConfigured: true,
  supabase: { auth: {
    getSession: () => Promise.resolve({ data: { session: auth.signedIn ? { user: { id: 'keyboard-learner', user_metadata: {} } } : null }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
  } },
  displayName: () => 'Test learner', avatarUrl: () => undefined,
  signInWithProvider: vi.fn(), signOut: vi.fn(),
}));
vi.mock('../../App', () => ({ default: function MockWorkbench({ learning }: { learning?: { onControls: (value: unknown) => void } }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('build');
  // Expose the same UI control contract as the real workbench.
  return <>
    {learning ? <button onClick={() => learning.onControls({ available: true, run: workbench.run })}>Ready workbench</button> :
      <div className="workbench-toolbar"><div className="run-controls"><button className="primary-button" onClick={workbench.run}>Build &amp; run</button></div></div>}
    <div className="cm-editor" tabIndex={0} data-testid="editor" />
    <button id="serial-tab" role="tab" aria-selected={tab === 'serial'} onClick={() => { setOpen(tab === 'serial' ? !open : true); setTab('serial'); }}>Serial</button>
    {learning && <button className="output-drawer-toggle" aria-expanded={open}>Output console</button>}
  </>;
} }));

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; }, clear: () => values.clear(),
    getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: key => { values.delete(key); }, key: index => [...values.keys()][index] ?? null,
  };
}
function press(key: string, target: Window | Element = window) { fireEvent.keyDown(target, { key }); }
function chord(key: string, target: Window | Element = window) { press('g', target); press(key, target); }

beforeEach(() => {
  auth.signedIn = true;
  workbench.run.mockReset();
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('scrollTo', vi.fn());
  history.replaceState(null, '', '/#/course');
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

async function openApp() {
  render(<LearningApp />);
  await screen.findByRole('link', { name: 'Home' });
}

describe('LearningApp shortcuts', () => {
  it.each([['h', '#/home'], ['c', '#/course'], ['p', '#/projects'], ['d', '#/challenge']])('g %s navigates to %s without input focus', async (key, hash) => {
    await openApp();
    chord(key);
    expect(location.hash).toBe(hash);
    // Flush the browser hashchange before cleanup.
    await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); });
  });

  it('does not navigate when typing g h into a form field', async () => {
    await openApp();
    const field = document.createElement('input');
    document.body.append(field);
    field.focus();
    chord('h', field);
    expect(location.hash).toBe('#/course');
    field.remove();
  });

  it('? opens accessible help; Esc closes it and returns focus', async () => {
    await openApp();
    const previous = screen.getByRole('button', { name: 'Keyboard shortcuts' });
    previous.focus();
    press('?');
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(dialog.getAttribute('aria-describedby')).toBe('shortcut-help-description');
    const close = screen.getByRole('button', { name: 'Close keyboard shortcuts' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(close);
    chord('h');
    expect(location.hash).toBe('#/course');
    press('Escape', close);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(previous);
  });

  it('help is discoverable by button and dismisses on its backdrop or native cancel', async () => {
    await openApp();
    const trigger = screen.getByRole('button', { name: 'Keyboard shortcuts' });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByText('Go anywhere'));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('dialog'));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(trigger);
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { bubbles: true, cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Esc dismisses the sign-in prompt without changing its route', async () => {
    auth.signedIn = false;
    history.replaceState(null, '', '/#/home');
    render(<LearningApp />);
    const dialog = await screen.findByRole('dialog', { name: 'Sign in to start building' });
    press('Escape', dialog);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(location.hash).toBe('#/home');
  });

  it('does not open help over the sign-in prompt, but enables it after Esc', async () => {
    auth.signedIn = false;
    render(<LearningApp />);
    await act(async () => {
      location.hash = '#/home';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const prompt = await screen.findByRole('dialog', { name: 'Sign in to start building' });
    press('?', prompt);
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Sign in to start building' })).toBe(prompt);
    press('Escape', prompt);
    expect(screen.queryByRole('dialog')).toBeNull();
    press('?');
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
  });

  it.each(['challenge', 'project'])('uses Run and Serial controls on the %s workbench', async view => {
    const hash = view === 'challenge' ? '#/challenge' : `#/projects/${createProject('Shortcut sketch', 'arduino-uno').id}`;
    history.replaceState(null, '', `/${hash}`);
    render(<LearningApp />);
    if (view === 'challenge') fireEvent.click(await screen.findByRole('button', { name: 'Ready workbench' }));
    else await screen.findByRole('button', { name: 'Build & run' });
    press('r');
    expect(workbench.run).toHaveBeenCalledTimes(1);
    press('.');
    expect(screen.getByRole('tab', { name: 'Serial' }).getAttribute('aria-selected')).toBe('true');
    if (view === 'challenge') expect(screen.getByRole('button', { name: 'Output console' }).getAttribute('aria-expanded')).toBe('true');
    press('.');
    expect(screen.getByRole('tab', { name: 'Serial' }).getAttribute('aria-selected')).toBe('true');
    if (view === 'challenge') expect(screen.getByRole('button', { name: 'Output console' }).getAttribute('aria-expanded')).toBe('true');
  });

  it.each(['challenge', 'project'])('does not navigate lesson steps on the %s workbench', async view => {
    const hash = view === 'challenge' ? '#/challenge' : `#/projects/${createProject('Shortcut sketch', 'arduino-uno').id}`;
    history.replaceState(null, '', `/${hash}`);
    render(<LearningApp />);
    await screen.findByRole('tab', { name: 'Serial' });
    press('[');
    expect(location.hash).toBe(hash);
    press(']');
    expect(location.hash).toBe(hash);
    expect(workbench.run).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: 'Serial' }).getAttribute('aria-selected')).toBe('false');
  });

  it.each(['#/course', '#/projects', '#/projects/missing'])('ignores workbench keys when no workbench is mounted on %s', async hash => {
    history.replaceState(null, '', `/${hash}`);
    await openApp();
    for (const key of ['r', '.', '[', ']']) press(key);
    expect(location.hash).toBe(hash);
    expect(workbench.run).not.toHaveBeenCalled();
    expect(screen.queryByRole('tab', { name: 'Serial' })).toBeNull();
  });

  it.each(['exercise', 'project'] as const)('uses %s workbench Run and Serial controls; step navigation does not complete work', async kind => {
    const lesson = courseLessons(arduinoCourse).find(item => item.steps.some(step => step.kind === kind))!;
    const step = lesson.steps.find(item => item.kind === kind)!;
    const index = lesson.steps.indexOf(step);
    const hash = `#/learn/${lesson.id}/${step.id}`;
    history.replaceState(null, '', `/${hash}`);
    render(<LearningApp />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ready workbench' }));
    press('r');
    expect(workbench.run).toHaveBeenCalledTimes(1);
    press('.');
    expect(screen.getByRole('tab', { name: 'Serial' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('button', { name: 'Output console' }).getAttribute('aria-expanded')).toBe('true');
    press('.');
    expect(screen.getByRole('button', { name: 'Output console' }).getAttribute('aria-expanded')).toBe('true');
    screen.getByTestId('editor').focus();
    press('r');
    press('[');
    expect(workbench.run).toHaveBeenCalledTimes(1);
    expect(location.hash).toBe(hash);
    screen.getByTestId('editor').blur();
    if (index + 1 === lesson.steps.length) { press(']'); expect(location.hash).toBe(hash); }
    press('[');
    expect(location.hash).toBe(`#/learn/${lesson.id}/${lesson.steps[index - 1].id}`);
    await act(async () => { window.dispatchEvent(new HashChangeEvent('hashchange')); });
  });
});

function HookHarness({ onHome }: { onHome: () => void }) {
  useKeyboardShortcuts({ 'g h': onHome });
  return <><input aria-label="Input" /><textarea aria-label="Textarea" /><div contentEditable aria-label="Editable"><span>Nested editable</span></div><div className="cm-editor" tabIndex={0} data-testid="code-mirror" /></>;
}

describe('useKeyboardShortcuts', () => {
  it('times out a chord after 1.5 seconds, then accepts a new chord', () => {
    vi.useFakeTimers();
    const onHome = vi.fn();
    render(<HookHarness onHome={onHome} />);
    press('g');
    act(() => { vi.advanceTimersByTime(1500); });
    press('h');
    expect(onHome).not.toHaveBeenCalled();
    press('g');
    act(() => { vi.advanceTimersByTime(1499); });
    press('h');
    expect(onHome).toHaveBeenCalledTimes(1);
  });

  it.each(['Input', 'Textarea', 'Editable'])('ignores %s input and clears a pending prefix on focus', label => {
    const onHome = vi.fn();
    render(<HookHarness onHome={onHome} />);
    press('g');
    const field = screen.getByLabelText(label);
    field.focus();
    chord('h', field);
    field.blur();
    press('h');
    expect(onHome).not.toHaveBeenCalled();
  });

  it('ignores CodeMirror focus, IME, repeats, modifiers, and unrelated keys', () => {
    const onHome = vi.fn();
    render(<HookHarness onHome={onHome} />);
    const editor = screen.getByTestId('code-mirror');
    editor.focus();
    chord('h');
    editor.blur();
    for (const options of [{ isComposing: true }, { repeat: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      fireEvent.keyDown(window, { key: 'g', ...options }); press('h');
    }
    press('g'); press('x'); press('h');
    expect(onHome).not.toHaveBeenCalled();
    chord('h');
    expect(onHome).toHaveBeenCalledOnce();
  });

  it.each(['dialog', 'aria'])('blocks shortcuts while another %s modal is open', kind => {
    const onHome = vi.fn();
    render(<HookHarness onHome={onHome} />);
    const modal = document.createElement(kind === 'dialog' ? 'dialog' : 'div');
    if (kind === 'dialog') modal.setAttribute('open', '');
    else { modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true'); }
    document.body.append(modal);
    try {
      chord('h');
      expect(onHome).not.toHaveBeenCalled();
    } finally { modal.remove(); }
    chord('h');
    expect(onHome).toHaveBeenCalledOnce();
  });

  it('uses fresh handlers and removes listeners/timers on unmount', () => {
    vi.useFakeTimers();
    const old = vi.fn(); const fresh = vi.fn();
    const view = render(<HookHarness onHome={old} />);
    view.rerender(<HookHarness onHome={fresh} />);
    chord('h');
    expect(old).not.toHaveBeenCalled();
    expect(fresh).toHaveBeenCalledOnce();
    press('g'); view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    chord('h');
    expect(fresh).toHaveBeenCalledOnce();
  });
});
