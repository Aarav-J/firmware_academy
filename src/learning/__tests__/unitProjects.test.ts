import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LearningApp, { calculateLocalXp } from '../LearningApp';
import { CapstoneCompletion } from '../CapstoneCompletion';
import { arduinoCourse } from '../course';
import { assessExercise } from '../assessment';
import { asExerciseStep } from '../project-step';
import { decodeCircuitDraft } from '../circuit-model';
import { courseLessons, decodeProgress, initialProgress, lessonComplete, PROGRESS_STORAGE_KEY } from '../progress';
import { stepKey } from '../types';
import type { LearningProgress, LearningWorkspace, ProjectStep, WorkbenchObservation } from '../types';

const state = vi.hoisted(() => ({ pushed: null as LearningProgress | null }));
vi.mock('../auth', () => ({
  AUTH_RETURN_HASH_KEY: 'auth-return', supabaseConfigured: true,
  supabase: { auth: {
    getSession: async () => ({ data: { session: { user: { id: 'learner', user_metadata: {} } } }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
  } },
  signInWithProvider: vi.fn(), signOut: vi.fn(), displayName: () => 'Learner', avatarUrl: () => undefined,
}));
vi.mock('../progressSync', () => ({
  initProgressSync: () => ({ onSignIn: vi.fn(), push: (value: LearningProgress) => { state.pushed = value; }, dispose: vi.fn() }),
}));
vi.mock('../../App', () => ({ default: ({ learning }: { learning: LearningWorkspace }) => createElement('div', {},
  createElement('button', { onClick: () => learning.onObservation(beaconObservation()) }, 'Supply beacon evidence'),
  createElement('button', { onClick: () => learning.onSourceChange('// my beacon\nvoid setup() {}\nvoid loop() {}') }, 'Edit sketch'),
) }));

const lessons = courseLessons(arduinoCourse);
const beaconLesson = arduinoCourse.units.find(unit => unit.id === 'meet-the-board')!.lessons.at(-1)!;
const beacon = beaconLesson.steps.at(-1) as ProjectStep;
const beaconKey = stepKey(beaconLesson.id, beacon.id);

function beaconObservation(): WorkbenchObservation {
  const pins = Array(20).fill(0); pins[13] = 1;
  return { built: true, state: 'running', timeUs: 1_600_000, pins,
    trace: Array.from({ length: 7 }, (_, index) => ({ type: 'pin' as const, pin: 13, level: (index % 2 === 0 ? 1 : 0) as 0 | 1, timeUs: index * 250_000 })),
  };
}

function storage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; }, clear: () => values.clear(),
    getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); },
    removeItem: key => { values.delete(key); }, key: index => [...values.keys()][index] ?? null,
  };
}

beforeEach(() => {
  state.pushed = null;
  vi.stubGlobal('localStorage', storage());
  vi.stubGlobal('sessionStorage', storage());
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('scrollTo', vi.fn());
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } });
  history.replaceState(null, '', '/#/course');
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function renderCompletion(source = '// learner sketch') {
  return render(createElement(CapstoneCompletion, { step: beacon, source, xp: calculateLocalXp([beaconKey], {}), nextLabel: 'Next unit', onNext: vi.fn(), onReview: vi.fn() }));
}

async function openBeacon() {
  const progress = { ...initialProgress(arduinoCourse), lessonId: beaconLesson.id, stepId: beacon.id,
    completedSteps: beaconLesson.steps.filter(step => step.kind !== 'project').map(step => stepKey(beaconLesson.id, step.id)),
    drafts: { [beaconKey]: '// my finished beacon\nvoid setup() {}\nvoid loop() {}' },
  };
  localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progress));
  history.replaceState(null, '', `/#/learn/${beaconLesson.id}/${beacon.id}`);
  render(createElement(LearningApp));
  await screen.findByRole('button', { name: 'Supply beacon evidence' });
  return progress;
}

describe('unit-ending projects', () => {
  it('ends every substantive Arduino unit in one buildable, shareable project', () => {
    const substantive = arduinoCourse.units.filter(unit => unit.lessons.some(lesson => lesson.steps.some(step => step.kind === 'exercise' || step.kind === 'circuit')));
    expect(substantive).toHaveLength(11);
    for (const unit of substantive) {
      const projects = unit.lessons.flatMap(lesson => lesson.steps.filter(step => step.kind === 'project'));
      expect(projects).toHaveLength(1);
      expect(unit.lessons.at(-1)!.steps.at(-1)).toBe(projects[0]);
      expect(projects[0].artifactTitle).toBeTruthy();
      expect(projects[0].artifactShareCaption).toBeTruthy();
      expect(projects[0].starterCode).toContain('void loop()');
      expect(projects[0].goals.some(goal => goal.rule !== 'build')).toBe(true);
    }
    expect(new Set(lessons.flatMap(lesson => lesson.steps.map(step => stepKey(lesson.id, step.id)))).size)
      .toBe(lessons.reduce((count, lesson) => count + lesson.steps.length, 0));
  });

  it('assesses a project with exactly the same real evidence as an exercise', () => {
    expect(assessExercise(beacon, beaconObservation())).toEqual(assessExercise(asExerciseStep(beacon), beaconObservation()));
    expect(assessExercise(beacon, beaconObservation()).every(result => result.passed)).toBe(true);
    expect(assessExercise(beacon, null).every(result => !result.passed)).toBe(true);
    expect(assessExercise(beacon, { ...beaconObservation(), trace: [] }).some(result => !result.passed)).toBe(true);
  });

  it('renders artifact, summary, XP and caption; Copy writes the exact share caption', async () => {
    renderCompletion();
    expect(screen.getByRole('heading', { name: beacon.artifactTitle })).toBeTruthy();
    expect(screen.getByText('What you built')).toBeTruthy();
    expect(screen.getByText('+25 XP earned')).toBeTruthy();
    expect(screen.getByText(beacon.artifactShareCaption)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy share caption' }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(beacon.artifactShareCaption);
    expect(await screen.findByText('Share caption copied.')).toBeTruthy();
  });

  it('offers manual copy recovery if clipboard access fails', async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValue(new Error('Denied'));
    renderCompletion();
    fireEvent.click(screen.getByRole('button', { name: 'Copy share caption' }));
    expect(await screen.findByText(/Select the caption below/)).toBeTruthy();
    expect(screen.getByText(beacon.artifactShareCaption)).toBeTruthy();
  });

  it('downloads the learner sketch, not the starter, using the shared source export', async () => {
    const create = vi.fn().mockReturnValue('blob:sketch');
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderCompletion('// exact learner sketch');
    fireEvent.click(screen.getByRole('button', { name: 'Download sketch' }));
    expect(create).toHaveBeenCalledOnce();
    const blob = create.mock.calls[0][0] as Blob;
    const contents = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsText(blob); });
    expect(contents).toBe('// exact learner sketch');
    expect((click.mock.instances[0] as HTMLAnchorElement).download).toBe('a-2-hz-beacon.ino');
  });

  it('routes the project into the exercise shell and only completes after a passing check', async () => {
    const before = await openBeacon();
    expect(screen.queryByRole('button', { name: 'Complete capstone' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Check work' }));
    expect(screen.queryByRole('button', { name: 'Complete capstone' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Supply beacon evidence' }));
    fireEvent.click(screen.getByRole('button', { name: 'Check work' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete capstone' }));
    await screen.findByRole('heading', { name: beacon.artifactTitle });
    await waitFor(() => expect(state.pushed?.completedSteps).toContain(beaconKey));
    expect(lessonComplete(beaconLesson, state.pushed!)).toBe(true);
    expect(calculateLocalXp(state.pushed!.completedSteps, {})).toBe(calculateLocalXp(before.completedSteps, {}) + 25);
    expect(screen.getByText(beacon.artifactShareCaption)).toBeTruthy();
  });

  it('retains project drafts and XP-worthy completion through existing progress decoding', () => {
    const progress = { ...initialProgress(arduinoCourse), lessonId: beaconLesson.id, stepId: beacon.id,
      completedSteps: [beaconKey, beaconKey], drafts: { [beaconKey]: '// saved project' } };
    const restored = decodeProgress(arduinoCourse, JSON.stringify(progress));
    expect(restored.drafts[beaconKey]).toBe('// saved project');
    expect(restored.completedSteps).toEqual([beaconKey]);
    expect(calculateLocalXp(restored.completedSteps, {})).toBe(25);
    expect(restored.stepId).toBe('project');
  });

  it('shows capstone completion on direct entry even when earlier lesson steps are unfinished', async () => {
    const progress = { ...initialProgress(arduinoCourse), lessonId: beaconLesson.id, stepId: beacon.id,
      completedSteps: [], drafts: { [beaconKey]: '// direct-entry sketch' } };
    localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progress));
    history.replaceState(null, '', `/#/learn/${beaconLesson.id}/${beacon.id}`);
    render(createElement(LearningApp));
    fireEvent.click(await screen.findByRole('button', { name: 'Supply beacon evidence' }));
    fireEvent.click(screen.getByRole('button', { name: 'Check work' }));
    fireEvent.click(screen.getByRole('button', { name: 'Complete capstone' }));
    expect(await screen.findByRole('heading', { name: beacon.artifactTitle })).toBeTruthy();
    expect(state.pushed?.completedSteps).toEqual([beaconKey]);
    expect(lessonComplete(beaconLesson, state.pushed!)).toBe(false);
    expect(calculateLocalXp(state.pushed!.completedSteps, {})).toBe(25);
  });

  it('decodes project circuit drafts through the existing circuits map', () => {
    const lesson = arduinoCourse.units.find(unit => unit.id === 'connect-a-circuit')!.lessons.at(-1)!;
    const project = lesson.steps.at(-1) as ProjectStep;
    const key = stepKey(lesson.id, project.id);
    const circuit = decodeCircuitDraft(project.hardware!, null);
    const progress = { ...initialProgress(arduinoCourse), lessonId: lesson.id, stepId: project.id,
      drafts: { [key]: '// circuit beacon' }, circuits: { [key]: circuit } };
    const decoded = decodeProgress(arduinoCourse, JSON.stringify(progress));
    expect(decoded.circuits[key]).toEqual(circuit);
    expect(decoded.drafts[key]).toBe('// circuit beacon');
  });

  it('reports download failures without hiding the artifact or navigation', () => {
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: () => { throw new Error('No object URLs'); } }));
    renderCompletion();
    fireEvent.click(screen.getByRole('button', { name: 'Download sketch' }));
    expect(screen.getByRole('alert').textContent).toContain('Could not download');
    expect(screen.getByRole('button', { name: 'Review this project' })).toBeTruthy();
  });

  it('invalidates a passing project check when the source changes', async () => {
    await openBeacon();
    fireEvent.click(screen.getByRole('button', { name: 'Supply beacon evidence' }));
    fireEvent.click(screen.getByRole('button', { name: 'Check work' }));
    expect(screen.getByRole('button', { name: 'Complete capstone' })).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Edit sketch' })); });
    expect(screen.queryByRole('button', { name: 'Complete capstone' })).toBeNull();
    expect(state.pushed?.drafts[beaconKey]).toContain('// my beacon');
    expect(state.pushed?.completedSteps).not.toContain(beaconKey);
  });
});
