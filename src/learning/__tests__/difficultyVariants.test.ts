import { createElement, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LearningApp from '../LearningApp';
import { arduinoCourse } from '../course';
import { courseLessons, decodeProgress, initialProgress } from '../progress';
import { asExerciseStep } from '../project-step';
import { availableVariants, chosenVariant, hintKey, revealHintAfterFailures, selectVariant, variantContent } from '../difficulty-variants';
import type { LearningProgress, LearningWorkspace } from '../types';
import { stepKey } from '../types';

const saved = vi.hoisted(() => ({ progress: null as LearningProgress | null }));
vi.mock('../auth', () => ({
  AUTH_RETURN_HASH_KEY: 'test-auth-return', supabaseConfigured: true,
  supabase: { auth: {
    getSession: async () => ({ data: { session: { user: { id: 'difficulty-learner' } } }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
  } },
  signInWithProvider: vi.fn(), signOut: vi.fn(), displayName: () => 'Learner', avatarUrl: () => undefined,
}));
vi.mock('../progressSync', () => ({ initProgressSync: (options: { setLocal: (value: LearningProgress) => void }) => {
  const accountProgress = saved.progress;
  return { onSignIn: () => { if (accountProgress) options.setLocal(accountProgress); },
    push: (value: LearningProgress) => { saved.progress = value; }, dispose: vi.fn() };
} }));
vi.mock('../../App', () => ({ default: ({ learning }: { learning: LearningWorkspace }) => {
  // The real workbench also initializes its editor from source only at mount.
  const [source, setSource] = useState(learning.source);
  return createElement('textarea', { 'aria-label': 'Sketch', value: source, onChange: (event: { target: { value: string } }) => {
    setSource(event.target.value); learning.onSourceChange(event.target.value);
  } });
} }));

const lesson = courseLessons(arduinoCourse).find(item => item.steps.some(part => part.kind === 'exercise'))!;
const step = lesson.steps.find(part => part.kind === 'exercise')!;
const key = stepKey(lesson.id, step.id);
const restored = (progress: LearningProgress) => decodeProgress(arduinoCourse, JSON.stringify(progress));

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return { get length() { return values.size; }, clear: () => values.clear(), getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)); }, removeItem: key => { values.delete(key); }, key: index => [...values.keys()][index] ?? null };
}

beforeEach(() => {
  saved.progress = initialProgress(arduinoCourse);
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('scrollTo', vi.fn());
  history.replaceState(null, '', `/#/learn/${lesson.id}/${step.id}`);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function choose(label: string) {
  const picker = screen.getByLabelText('Exercise difficulty');
  fireEvent.click(picker);
  fireEvent.click(within(picker.parentElement!).getByRole('button', { name: label, hidden: true }));
}

describe('difficulty variants', () => {
  it('defaults old exercises and absent choices to guided', () => {
    const legacy = { ...step, variants: undefined };
    expect(availableVariants(legacy)).toEqual(['guided']);
    expect(chosenVariant(legacy, initialProgress(arduinoCourse), key)).toBe('guided');
    expect(variantContent(legacy, 'guided')).toEqual({ starterCode: step.starterCode, hints: step.hints });
    expect(decodeProgress(arduinoCourse, '{"version":1}').variantChoices).toEqual({});
  });

  it('preserves variant choices, drafts and hint reveals for project steps', () => {
    const projectLesson = courseLessons(arduinoCourse).find(item => item.steps.some(part => part.kind === 'project'))!;
    const project = projectLesson.steps.find(part => part.kind === 'project')!;
    const withVariants = { ...project, variants: { challenge: { starterCode: '// project challenge', hints: ['Project hint'] } } };
    const projectKey = stepKey(projectLesson.id, project.id);
    const course = { ...arduinoCourse, units: [{ ...arduinoCourse.units[0], lessons: [{ ...projectLesson, steps: [withVariants] }] }] };
    const selected = selectVariant(initialProgress(course), projectKey, withVariants, 'challenge', vi.fn());
    const decoded = decodeProgress(course, JSON.stringify(revealHintAfterFailures(selected, projectKey, 'challenge', 2)));
    expect(chosenVariant(withVariants, decoded, projectKey)).toBe('challenge');
    expect(decoded.drafts[projectKey]).toBe('// project challenge');
    expect(decoded.hintsRevealed[hintKey(projectKey, 'challenge')]).toBe(true);
    expect(asExerciseStep(withVariants).variants).toEqual(withVariants.variants);
    expect(variantContent(project, 'guided')).toEqual({ starterCode: project.starterCode, hints: [] });
  });

  it('renders the variant picker on a project without changing capstone content', async () => {
    const projectLesson = courseLessons(arduinoCourse).find(item => item.steps.some(part => part.kind === 'project'))!;
    const project = projectLesson.steps.find(part => part.kind === 'project')!;
    const original = project.variants;
    project.variants = { challenge: { starterCode: '// capstone challenge' } };
    try {
      history.replaceState(null, '', `/#/learn/${projectLesson.id}/${project.id}`);
      render(createElement(LearningApp));
      await screen.findByRole('textbox', { name: 'Sketch' });
      await choose('Challenge');
      expect((screen.getByRole('textbox', { name: 'Sketch' }) as HTMLTextAreaElement).value).toBe('// capstone challenge');
      expect(saved.progress!.variantChoices[stepKey(projectLesson.id, project.id)]).toBe('challenge');
      expect(screen.getByRole('heading', { name: project.title })).toBeTruthy();
    } finally {
      project.variants = original;
    }
  });

  it('persists valid selections and safely drops malformed, unavailable and unknown choices', () => {
    const selected = selectVariant(initialProgress(arduinoCourse), key, step, 'challenge', vi.fn());
    expect(chosenVariant(step, restored(selected), key)).toBe('challenge');
    const invalid = decodeProgress(arduinoCourse, JSON.stringify({ ...selected, variantChoices: { [key]: 'expert', missing: 'guided' }, hintsRevealed: { [hintKey(key, 'guided')]: 'true', missing: true } }));
    expect(invalid.variantChoices).toEqual({});
    expect(invalid.hintsRevealed).toEqual({});
    expect(chosenVariant(step, invalid, key)).toBe('guided');
    const arrays = decodeProgress(arduinoCourse, JSON.stringify({ version: 1, variantChoices: [], hintsRevealed: [] }));
    expect(arrays.variantChoices).toEqual({});
    expect(arrays.hintsRevealed).toEqual({});
  });

  it('swaps absent and unchanged drafts without confirmation; edited drafts need consent', () => {
    const confirm = vi.fn(() => false);
    const initial = initialProgress(arduinoCourse);
    expect(selectVariant(initial, key, step, 'challenge', confirm).drafts[key]).toBe(step.variants!.challenge!.starterCode);
    expect(selectVariant({ ...initial, drafts: { [key]: step.starterCode } }, key, step, 'unassisted', confirm).drafts[key]).toBe(step.variants!.unassisted!.starterCode);
    expect(confirm).not.toHaveBeenCalled();
    const edited = { ...initial, drafts: { [key]: 'my sketch' }, completedSteps: [key] };
    expect(selectVariant(edited, key, step, 'challenge', confirm)).toBe(edited);
    expect(confirm).toHaveBeenCalledOnce();
    const accepted = selectVariant(edited, key, step, 'challenge', () => true);
    expect(accepted.drafts[key]).toBe(step.variants!.challenge!.starterCode);
    expect(accepted.completedSteps).not.toContain(key);
  });

  it('reveals hints at two failures, persists them, and isolates step+variant keys', () => {
    const initial = initialProgress(arduinoCourse);
    expect(revealHintAfterFailures(initial, key, 'guided', 1)).toBe(initial);
    const unlocked = restored(revealHintAfterFailures(initial, key, 'guided', 2));
    expect(unlocked.hintsRevealed[hintKey(key, 'guided')]).toBe(true);
    expect(unlocked.hintsRevealed[hintKey(key, 'challenge')]).toBeUndefined();
    expect(revealHintAfterFailures(unlocked, key, 'guided', 0)).toBe(unlocked);
  });

  it('wires the picker to the actual editor and confirms before discarding changes', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(createElement(LearningApp));
    const editor = await screen.findByRole('textbox', { name: 'Sketch' });
    await choose('Challenge');
    expect((screen.getByRole('textbox', { name: 'Sketch' }) as HTMLTextAreaElement).value).toBe(step.variants!.challenge!.starterCode);
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Sketch' }), { target: { value: 'edited sketch' } });
    await choose('Unassisted');
    expect(confirm).toHaveBeenCalledOnce();
    expect((screen.getByRole('textbox', { name: 'Sketch' }) as HTMLTextAreaElement).value).toBe('edited sketch');
    expect(saved.progress!.variantChoices[key]).toBe('challenge');
    confirm.mockReturnValue(true);
    await choose('Unassisted');
    expect((screen.getByRole('textbox', { name: 'Sketch' }) as HTMLTextAreaElement).value).toBe(step.variants!.unassisted!.starterCode);
    expect(saved.progress!.variantChoices[key]).toBe('unassisted');
    expect(editor).not.toBe(screen.getByRole('textbox', { name: 'Sketch' }));
  });

  it('unlocks the rendered hints on the second failed check and retains them across difficulty changes', async () => {
    const view = render(createElement(LearningApp));
    await screen.findByRole('textbox', { name: 'Sketch' });
    fireEvent.click(screen.getByRole('button', { name: 'Check work' }));
    expect(screen.queryByText(step.hints[0], { exact: false })).toBeNull();
    await choose('Challenge');
    fireEvent.click(screen.getByRole('button', { name: 'Check work' }));
    expect(screen.queryByText(step.variants!.challenge!.hints![0], { exact: false })).toBeNull();
    await choose('Guided');
    fireEvent.click(screen.getByRole('button', { name: 'Check work' }));
    expect(screen.getByText(step.hints[0], { exact: false })).toBeTruthy();
    expect(saved.progress!.hintsRevealed[hintKey(key, 'guided')]).toBe(true);
    await choose('Challenge');
    expect(screen.queryByText(step.hints[0], { exact: false })).toBeNull();
    await choose('Guided');
    expect(screen.getByText(step.hints[0], { exact: false })).toBeTruthy();
    const durable = restored(saved.progress!);
    view.unmount();
    saved.progress = durable;
    render(createElement(LearningApp));
    await waitFor(() => expect(screen.getByText(step.hints[0], { exact: false })).toBeTruthy());
  });
});
