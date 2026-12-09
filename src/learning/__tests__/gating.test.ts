import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session, User } from '@supabase/supabase-js';
import LearningApp from '../LearningApp';
import { arduinoCourse } from '../course';
import { courseLessons, initialProgress, PROGRESS_STORAGE_KEY } from '../progress';
import { AUTH_RETURN_HASH_KEY } from '../auth';
import { MIGRATION_NOTICE_KEY } from '../LocalMigrationNotice';

const auth = vi.hoisted(() => ({
  session: null as Session | null,
  changed: null as ((event: string, session: Session | null) => void) | null,
  signIn: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../auth', () => ({
  AUTH_RETURN_HASH_KEY: 'firmware-academy:auth-return-hash',
  supabaseConfigured: true,
  supabase: { auth: {
    getSession: () => Promise.resolve({ data: { session: auth.session }, error: null }),
    onAuthStateChange: (callback: typeof auth.changed) => { auth.changed = callback; return { data: { subscription: { unsubscribe: vi.fn() } } }; },
  } },
  signInWithProvider: auth.signIn,
  signOut: vi.fn(),
  displayName: (user: User | null) => user ? 'Test learner' : 'Guest',
  avatarUrl: () => undefined,
}));
vi.mock('../../App', () => ({ default: () => createElement('div', { 'data-testid': 'workbench' }, 'Simulator') }));

const lessons = courseLessons(arduinoCourse);
const firstLesson = lessons[0];
const firstHash = `#/learn/${firstLesson.id}/${firstLesson.steps[0].id}`;
const userSession = { user: { id: 'learner', user_metadata: {}, email: 'learner@example.com' } } as Session;

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: key => { values.delete(key); },
    key: index => [...values.keys()][index] ?? null,
  };
}

beforeEach(() => {
  auth.session = null;
  auth.changed = null;
  // Avoid Node 25's process-wide Web Storage and isolate each browser visit.
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  history.replaceState(null, '', '/#/course');
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('scrollTo', vi.fn());
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function navigate(hash: string) {
  await act(async () => {
    history.replaceState(null, '', `/${hash}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

async function clickLesson() {
  fireEvent.click(screen.getByRole('button', { name: `${auth.session ? 'Open' : 'Sign in to start'} ${firstLesson.title}` }));
  await waitFor(() => expect(location.hash).toBe(firstHash));
}

describe('account gating', () => {
  it('keeps the outline public, then prompts a signed-out learner and preserves the OAuth destination', async () => {
    render(createElement(LearningApp));
    expect(screen.getByText('Learn firmware from the pins up.')).toBeTruthy();
    // Course selector dropdown contains "Coming soon" badges, but closed by default
    await clickLesson();
    const prompt = within(await screen.findByRole('dialog', { name: 'Sign in to start building' }));
    expect(screen.queryByTestId('workbench')).toBeNull();
    fireEvent.click(prompt.getByRole('button', { name: 'Continue with GitHub' }));
    await waitFor(() => expect(auth.signIn).toHaveBeenCalledWith('github'));
    expect(sessionStorage.getItem(AUTH_RETURN_HASH_KEY)).toBe(firstHash);
    fireEvent.click(prompt.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(auth.signIn).toHaveBeenCalledWith('google'));
  });

  it('opens a lesson without the prompt for a signed-in learner', async () => {
    auth.session = userSession;
    render(createElement(LearningApp));
    await screen.findByRole('link', { name: 'Home' });
    await clickLesson();
    expect(await screen.findByRole('heading', { name: firstLesson.steps[0].title })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('preserves the legacy migration source when a signed-in learner completes a step', async () => {
    const stored = JSON.stringify(initialProgress(arduinoCourse));
    localStorage.setItem(PROGRESS_STORAGE_KEY, stored);
    auth.session = userSession;
    history.replaceState(null, '', `/${firstHash}`);
    render(createElement(LearningApp));
    await screen.findByRole('heading', { name: firstLesson.steps[0].title });

    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { name: firstLesson.steps[1].title });
    expect(screen.getByRole('button', { name: `Learn: ${firstLesson.steps[0].title}, step 1 of ${firstLesson.steps.length}, completed` })).toBeTruthy();
    expect(localStorage.getItem(PROGRESS_STORAGE_KEY)).toBe(stored);
  });

  it.each(['#/projects', '#/projects/local-project', '#/workbench', '#/home', firstHash])('blocks direct entry to %s without changing the URL', async hash => {
    history.replaceState(null, '', `/${hash}`);
    render(createElement(LearningApp));
    await screen.findByRole('dialog');
    expect(location.hash).toBe(hash);
    expect(screen.queryByTestId('workbench')).toBeNull();
    if (!hash.startsWith('#/learn/')) expect(screen.queryByRole('button', { name: 'Preview without an account' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close sign-in prompt' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(location.hash).toBe(hash);
  });

  it('requires explicit preview opt-in, never loads the simulator, and leaves progress untouched', async () => {
    const lesson = lessons.find(item => item.steps.some(step => step.kind === 'exercise'))!;
    const exercise = lesson.steps.find(step => step.kind === 'exercise')!;
    const stored = JSON.stringify(initialProgress(arduinoCourse));
    localStorage.setItem(PROGRESS_STORAGE_KEY, stored);
    history.replaceState(null, '', `/#/learn/${lesson.id}/${exercise.id}`);
    render(createElement(LearningApp));
    await screen.findByRole('dialog');
    expect(screen.queryByRole('region', { name: 'Exercise preview' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Preview without an account' }));
    expect(screen.getByLabelText('Read-only preview')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Exercise preview' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByTestId('workbench')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Build and run sketch' })).toBeNull();
    expect(localStorage.getItem(PROGRESS_STORAGE_KEY)).toBe(stored);
    await navigate('#/projects');
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.queryByLabelText('Read-only preview')).toBeNull();
  });

  it('waits for auth before opening protected content', async () => {
    history.replaceState(null, '', `/${firstHash}`);
    render(createElement(LearningApp));
    await screen.findByRole('dialog');
    await act(async () => { auth.changed?.('SIGNED_IN', userSession); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: firstLesson.steps[0].title })).toBeTruthy();
    expect(location.hash).toBe(firstHash);
  });

  it('shows the local migration notice once near home and respects dismissal after remount', async () => {
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(initialProgress(arduinoCourse)));
    auth.session = userSession;
    history.replaceState(null, '', '/#/home');
    const view = render(createElement(LearningApp));
    expect(await screen.findByText('Your local progress is being saved to your account.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss local progress notice' }));
    expect(localStorage.getItem(MIGRATION_NOTICE_KEY)).toBe('dismissed');
    view.unmount();
    render(createElement(LearningApp));
    await screen.findByRole('heading', { name: 'Test learner' });
    expect(screen.queryByText('Your local progress is being saved to your account.')).toBeNull();
  });

  it('does not show a migration notice for a new account without local progress', async () => {
    auth.session = userSession;
    history.replaceState(null, '', '/#/home');
    render(createElement(LearningApp));
    await screen.findByRole('heading', { name: 'Test learner' });
    expect(screen.queryByText('Your local progress is being saved to your account.')).toBeNull();
  });
});
