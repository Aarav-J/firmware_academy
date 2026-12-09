import type { ComponentProps } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LearnerHome, STREAK_KEY } from '../LearnerHome';
import { LessonContent } from '../LessonContent';
import { ProjectsHome } from '../ProjectsHome';
import { SerialMonitor } from '../../components/SerialMonitor';
import { auditReadSteps, readWordCount, splitLongRead } from '../readContent';
import { PROJECT_LIST_KEY } from '../projects';
import { notifyLearningStorage } from '../syncStorage';
import type { Course, LearningProgress, Lesson, ReadStep } from '../types';

vi.mock('../../environment-catalog', () => ({ useEnvironmentCatalog: () => ({ profiles: [] }) }));

const read: ReadStep = { id: 'read', kind: 'read', title: 'Meet the board', paragraphs: ['Your program runs on the board.'], takeaway: 'Start small.' };
const lesson: Lesson = { id: 'first', title: 'First lesson', description: 'Meet the board', durationMinutes: 5, steps: [read] };
const course: Course = { id: 'course', title: 'Arduino fundamentals', description: '', audience: '', board: 'Uno', units: [{ id: 'unit-1', title: 'Make it blink', description: '', lessons: [lesson] }] };
const progress: LearningProgress = { version: 1, lessonId: 'first', stepId: 'read', completedSteps: [], drafts: {}, predictions: {}, variantChoices: {}, hintsRevealed: {} };
const dailyChallenge = { dateKey: '2026-04-01', title: 'Daily timing', premise: 'Try a timing challenge.', xp: 30, completed: false };

function home(overrides: Partial<ComponentProps<typeof LearnerHome>> = {}) {
  const onContinueLesson = vi.fn();
  const onNewProject = vi.fn();
  const props = { course, progress, xp: 0, completedLessons: 0, displayName: 'Learner', dailyChallenge, onContinueLesson, onOpenCourse: vi.fn(), onOpenProject: vi.fn(), onNewProject, ...overrides };
  return { ...render(<LearnerHome {...props} />), props, onContinueLesson, onNewProject };
}

function renderRead(paragraphs: string[]) {
  return render(<LessonContent lesson={lesson} step={{ ...read, paragraphs }} onAnswer={vi.fn()} />);
}

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
    clear: () => storage.clear(),
  });
});
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('reading pauses', () => {
  it('inserts exactly one non-dismissable divider after the middle paragraph of a long read', () => {
    const paragraphs = Array.from({ length: 10 }, (_, index) => `Paragraph ${index + 1}.`);
    const { container } = renderRead(paragraphs);
    const pause = screen.getByRole('separator', { name: 'Take a breath' });
    expect(pause.previousElementSibling?.textContent).toBe('Paragraph 5.');
    expect(pause.nextElementSibling?.textContent).toBe('Paragraph 6.');
    expect(screen.getAllByRole('separator')).toHaveLength(1);
    expect(within(pause).queryByRole('button')).toBeNull();
    expect([...container.querySelectorAll('.lc-prose p')].map(p => p.textContent)).toEqual(paragraphs);
  });

  it('also splits a single paragraph exceeding 550 words without losing or reordering text', () => {
    const paragraph = Array.from({ length: 600 }, (_, index) => `word${index + 1}`).join(' ');
    renderRead([paragraph]);
    const pause = screen.getByRole('separator', { name: 'Take a breath' });
    expect(pause.previousElementSibling?.textContent?.trim().split(/\s+/)).toHaveLength(300);
    expect(pause.nextElementSibling?.textContent?.startsWith('word301 ')).toBe(true);
    const split = splitLongRead([paragraph])!;
    expect(split.before.join('') + split.after.join('')).toBe(paragraph);
  });

  it('does not add a divider at or below both thresholds', () => {
    expect(splitLongRead(['word '.repeat(550)])).toBeNull();
    renderRead(Array.from({ length: 8 }, () => 'A short paragraph.'));
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it.each(['---', '***', '___', '* * *', '  - - -'])('respects the authored %s thematic break', rule => {
    const paragraphs = ['word '.repeat(560), `Before\n${rule}\nAfter`, 'Last paragraph.'];
    renderRead(paragraphs);
    expect(screen.queryByRole('separator', { name: 'Take a breath' })).toBeNull();
    expect(screen.getByText('Last paragraph.')).toBeTruthy();
  });

  it('does not mistake inline dashes for an explicit break', () => {
    expect(splitLongRead(['word '.repeat(560), 'Before --- after'])).not.toBeNull();
  });

  it('audits every read step in dev and warns, but does not throw, above 900 words', () => {
    vi.stubEnv('DEV', true);
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const long = { ...read, id: 'long', paragraphs: ['word '.repeat(901)] };
    const fixture: Course = { ...course, units: [{ ...course.units[0], lessons: [{ ...lesson, steps: [read, long] }] }] };
    auditReadSteps(fixture);
    expect(info).toHaveBeenCalledTimes(2);
    expect(info.mock.calls[0][0]).toContain('6 words; Take a breath divider: no');
    expect(info.mock.calls[1][0]).toContain('901 words; Take a breath divider: yes');
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('exceeds 900 words'));
    expect(readWordCount(long.paragraphs)).toBe(901);
    vi.stubEnv('DEV', false);
    auditReadSteps(fixture);
    expect(info).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('first-run LearnerHome', () => {
  it('shows a single Start with Unit 1 card without level, streak, or daily cards', () => {
    const { container, onContinueLesson } = home({ progress: { ...progress, lessonId: 'not-the-first', stepId: 'not-first' } });
    expect(screen.getByRole('article', { name: 'Start with Unit 1 — Make it blink' })).toBeTruthy();
    expect(container.querySelectorAll('article')).toHaveLength(1);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(container.querySelector('.lh-level')).toBeNull();
    expect(container.querySelector('.lh-streak')).toBeNull();
    expect(container.querySelector('.lh-daily')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(onContinueLesson).toHaveBeenCalledExactlyOnceWith(lesson, read.id);
    expect(screen.getByRole('button', { name: 'Start' }).getAttribute('aria-busy')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(onContinueLesson).toHaveBeenCalledTimes(1);
  });

  it.each([
    { xp: 10 },
    { completedLessons: 1 },
    { progress: { ...progress, completedSteps: ['first/read'] } },
    { dailyChallenge: { ...dailyChallenge, completed: true } },
  ])('preserves the returning-user dashboard for existing activity: %j', overrides => {
    const { container } = home(overrides);
    expect(screen.queryByRole('article', { name: 'Start with Unit 1 — Make it blink' })).toBeNull();
    expect(container.querySelector('.lh-level')).toBeTruthy();
    expect(container.querySelector('.lh-streak')).toBeTruthy();
    expect(container.querySelector('.lh-daily')).toBeTruthy();
  });

  it('recognizes an existing streak and live project updates as activity', () => {
    localStorage.setItem(STREAK_KEY, JSON.stringify({ count: 2, lastActiveDay: '2026-04-01', weekly: [] }));
    const view = home();
    expect(screen.queryByRole('button', { name: 'Start' })).not.toBeNull(); // Course Start, not the first-run card.
    expect(screen.queryByRole('article', { name: 'Start with Unit 1 — Make it blink' })).toBeNull();
    view.unmount();
    localStorage.clear();
    home();
    expect(screen.getByRole('article', { name: 'Start with Unit 1 — Make it blink' })).toBeTruthy();
    act(() => {
      localStorage.setItem(PROJECT_LIST_KEY, JSON.stringify([{ id: 'one', name: 'Blink', profileId: 'arduino-uno', createdAt: 1, updatedAt: 1 }]));
      notifyLearningStorage(PROJECT_LIST_KEY);
    });
    expect(screen.queryByRole('article', { name: 'Start with Unit 1 — Make it blink' })).toBeNull();
    expect(screen.getByText('Blink')).toBeTruthy();
  });

  it('settles asynchronous Continue buttons and allows recovery from a failed route', async () => {
    let resolve!: () => void;
    const onContinueLesson = vi.fn().mockImplementationOnce(() => new Promise<void>(done => { resolve = done; })).mockRejectedValueOnce(new Error('route failed'));
    home({ xp: 5, onContinueLesson });
    const button = screen.getAllByRole('button', { name: 'Continue' })[0];
    fireEvent.click(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await act(async () => resolve());
    expect(button.getAttribute('aria-busy')).toBe('false');
    await act(async () => fireEvent.click(button));
    expect(screen.getByRole('alert').textContent).toContain('Try again');
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it('settles synchronous hash navigation on the route event', () => {
    home();
    const button = screen.getByRole('button', { name: 'Start' });
    fireEvent.click(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    act(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
    expect(button.getAttribute('aria-busy')).toBe('false');
  });
});

describe('empty project panels', () => {
  it('renders one full-width centered dashed creation card on the home dashboard', () => {
    const { onNewProject } = home({ xp: 1 });
    const section = screen.getByRole('region', { name: 'Your projects' });
    const cards = within(section).getAllByRole('button', { name: /Create your first project/ });
    expect(cards).toHaveLength(1);
    expect(cards[0].classList.contains('lh-project-empty')).toBe(true);
    expect(section.querySelector('.lh-projects')).toBeNull();
    fireEvent.click(cards[0]);
    expect(onNewProject).toHaveBeenCalledOnce();
  });

  it('renders one centered dashed card in ProjectsHome and opens the create panel', () => {
    const { container } = render(<ProjectsHome onOpen={vi.fn()} />);
    const cards = screen.getAllByRole('button', { name: /Create your first project/ });
    expect(cards).toHaveLength(1);
    expect(container.querySelectorAll('.projects-empty')).toHaveLength(1);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(cards[0]);
    expect(screen.getByRole('region', { name: 'Create a project' })).toBeTruthy();
    expect(container.querySelector('.projects-empty')).toBeNull();
  });
});

it('keeps the UART empty message and adds a quiet Run tip', () => {
  const { rerender } = render(<SerialMonitor lines={[]} onClear={vi.fn()} />);
  expect(screen.getByText(/Actual UART0 output from your firmware appears here/)).toBeTruthy();
  expect(screen.getByText('Tip: press Run to start the board.').tagName).toBe('SMALL');
  rerender(<SerialMonitor lines={[{ timeUs: 0, text: 'Hello' }]} onClear={vi.fn()} />);
  expect(screen.queryByText('Tip: press Run to start the board.')).toBeNull();
});
