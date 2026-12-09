import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowRight, Lightning, Plus } from '@phosphor-icons/react';
import type { Course, LearningProgress, Lesson } from './types';
import { courseLessons, resumeStep } from './progress';
import { listProjects, PROJECT_LIST_KEY, type SavedProject } from './projects';
import { notifyLearningStorage, subscribeLearningStorage } from './syncStorage';
import type { ProjectId } from '../workbench-contracts';

type Props = {
  course: Course;
  progress: LearningProgress;
  xp: number;
  completedLessons: number;
  onContinueLesson: (lesson: Lesson, stepId: string) => void | Promise<void>;
  onOpenCourse: () => void;
  onOpenProject: (id: string) => void;
  onNewProject: () => void;
  displayName: string | null;
  notice?: ReactNode;
  dailyChallenge?: { dateKey: string; title: string; premise: string; xp: number; completed: boolean };
  onStartChallenge?: () => void | Promise<void>;
};

type Track = { id: string; label: string; env: string; blurb: string; available: boolean };

const TRACKS: Track[] = [
  { id: 'arduino', label: 'Arduino fundamentals', env: 'Arduino', blurb: 'Loops, pins, buttons, PWM and timing on the Uno.', available: true },
  { id: 'stm32', label: 'STM32 bare-metal', env: 'STM32', blurb: 'Registers, SysTick and DMA on a Cortex-M4.', available: false },
  { id: 'zephyr', label: 'Zephyr RTOS', env: 'Zephyr', blurb: 'Threads, device tree and sensors.', available: false },
];

const ENV_LABEL: Record<ProjectId, string> = { 'arduino-uno': 'Arduino Uno', 'stm32-baremetal': 'STM32 bare-metal', 'stm32-zephyr': 'STM32 Zephyr', pico: 'Pico' };

function levelFromXp(xp: number) {
  const level = Math.floor(xp / 150) + 1;
  const base = (level - 1) * 150;
  return { level, current: xp - base, total: 150 };
}

function formatRelative(ts: number) {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  return new Date(ts).toLocaleDateString();
}

function RouteButton({ className, onNavigate, children }: { className: string; onNavigate?: () => void | Promise<void>; children: ReactNode }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const settled = () => setPending(false);
    window.addEventListener('hashchange', settled);
    return () => window.removeEventListener('hashchange', settled);
  }, []);

  async function navigate() {
    if (pending || !onNavigate) return;
    setPending(true);
    setFailed(false);
    try {
      const navigation = onNavigate();
      // Hash routes settle on hashchange/unmount; asynchronous routes can settle explicitly.
      if (navigation) { await navigation; setPending(false); }
    } catch {
      setPending(false);
      setFailed(true);
    }
  }

  return <>
    <button className={className} aria-busy={pending} disabled={pending || !onNavigate} onClick={() => void navigate()}>{children}</button>
    {failed && <small role="alert">Couldn’t open this page. Try again.</small>}
  </>;
}

export function LearnerHome({ course, progress, xp, completedLessons, onContinueLesson, onOpenCourse, onOpenProject, onNewProject, displayName, notice, dailyChallenge, onStartChallenge }: Props) {
  const [projects, setProjects] = useState<SavedProject[]>(listProjects);
  const [streak, setStreak] = useState(loadStreak);
  useEffect(() => {
    setProjects(listProjects());
    return subscribeLearningStorage(key => {
      if (key === PROJECT_LIST_KEY) setProjects(listProjects());
      if (key === STREAK_KEY) setStreak(loadStreak());
    });
  }, []);

  const lessons = courseLessons(course);
  const currentLesson = lessons.find(item => item.id === progress.lessonId) ?? lessons[0];
  const currentStepId = currentLesson ? resumeStep(currentLesson, progress) : '';
  const currentStep = currentLesson?.steps.find(item => item.id === currentStepId);
  const currentUnit = currentLesson ? course.units.find(unit => unit.lessons.includes(currentLesson)) : undefined;
  const unitIndex = currentUnit ? course.units.indexOf(currentUnit) : -1;
  const lessonIndex = currentLesson && currentUnit ? currentUnit.lessons.indexOf(currentLesson) : -1;
  const stepIndex = currentLesson && currentStep ? currentLesson.steps.indexOf(currentStep) : 0;
  const stepLabel = currentStep ? ({ read: 'Learn', explore: 'Visual', predict: 'Test', circuit: 'Practice', exercise: 'Build', project: 'Capstone' } as const)[currentStep.kind] : 'Learn';

  const arduinoPct = lessons.length ? Math.round(completedLessons / lessons.length * 100) : 0;
  const { level, current, total } = levelFromXp(xp);
  const ringCircumference = 2 * Math.PI * 24;
  const ringOffset = ringCircumference - (ringCircumference * Math.min(current, total)) / total;

  const firstLesson = lessons[0];
  const isFirstRun = completedLessons === 0 && progress.completedSteps.length === 0 && projects.length === 0 && streak.count === 0 && xp === 0 && !dailyChallenge?.completed;

  return (
    <main id="academy-content" className="learner-home" tabIndex={-1}>
      <div className="lh-hello">
        <div>
          <div className="lh-eyebrow"><span className="lh-eyebrow-dot" aria-hidden="true" />{isFirstRun ? 'Welcome' : 'Welcome back'}</div>
          <h1>{displayName || 'Learner'}</h1>
        </div>
        <p>{completedLessons} of {lessons.length} lessons complete</p>
      </div>

      {notice}
      {isFirstRun && firstLesson ? <article className="lh-continue" aria-label="Start with Unit 1 — Make it blink">
        <div className="lh-continue-info">
          <h2>Start with Unit 1 — Make it blink</h2>
          <small>Meet the board and run your first lesson. No hardware needed.</small>
        </div>
        <RouteButton className="lh-cta" onNavigate={() => onContinueLesson(firstLesson, firstLesson.steps[0].id)}>Start <ArrowRight size={16} weight="bold" aria-hidden="true" /></RouteButton>
      </article> : <div className="lh-grid">
        <section className="lh-main">
          <article className="lh-continue" aria-label="Continue where you left off">
            <div className="lh-continue-info">
              <h2>{currentLesson?.title ?? 'Start learning'} <span>· {stepLabel}</span></h2>
              <small>{unitIndex >= 0 ? `Unit ${unitIndex + 1} · Lesson ${lessonIndex + 1}` : 'Arduino fundamentals'} · step {stepIndex + 1} of {currentLesson?.steps.length ?? 0}</small>
            </div>
            <RouteButton className="lh-cta" onNavigate={currentLesson ? () => onContinueLesson(currentLesson, currentStepId) : undefined}>Continue <ArrowRight size={16} weight="bold" aria-hidden="true" /></RouteButton>
          </article>

          <section className="lh-section" aria-label="Your courses">
            <header><h3>Courses</h3><button className="lh-link" onClick={onOpenCourse}>Roadmap <ArrowRight size={13} weight="bold" /></button></header>
            <div className="lh-courses">
              {TRACKS.map(track => {
                const isArduino = track.id === 'arduino';
                const pct = isArduino ? arduinoPct : 0;
                const started = isArduino && completedLessons > 0;
                return (
                  <article key={track.id} className={`lh-course${track.available ? '' : ' is-locked'}`}>
                    <div className="lh-course-info">
                      <div className="lh-course-env">{track.env}</div>
                      <div className="lh-course-name">{track.label}</div>
                      <div className="lh-course-meta">{track.available ? (started ? `Lesson ${completedLessons + 1} of ${lessons.length}${currentUnit && isArduino ? ` · ${currentUnit.title}` : ''}` : track.blurb) : 'Coming soon'}</div>
                    </div>
                    <div className="lh-course-side">
                      <span className="lh-course-pct">{track.available ? `${pct}%` : '—'}</span>
                      <RouteButton className="lh-course-btn" onNavigate={track.available && currentLesson ? () => onContinueLesson(currentLesson, currentStepId) : undefined}>{track.available ? (started ? 'Continue' : 'Start') : 'Soon'}</RouteButton>
                    </div>
                    <div className="lh-course-bar"><span style={{ width: `${pct}%` }} /></div>
                  </article>
                );
              })}
            </div>
          </section>

          <section className="lh-section" aria-label="Your projects">
            <header><h3>Projects</h3><button className="lh-link" onClick={onNewProject}>All projects <ArrowRight size={13} weight="bold" /></button></header>
            {projects.length === 0 ? (
              <button className="lh-project is-new lh-project-empty" onClick={onNewProject}>
                <strong><Plus size={14} weight="bold" aria-hidden="true" />Create your first project</strong>
                <span>Pick a board and make a workspace of your own.</span>
              </button>
            ) : (
              <div className="lh-projects">
                {projects.slice(0, 2).map(project => (
                  <article key={project.id} className="lh-project" onClick={() => onOpenProject(project.id)} role="button" tabIndex={0} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpenProject(project.id); } }}>
                    <div className="lh-project-env">{ENV_LABEL[project.profileId]}</div>
                    <div className="lh-project-name">{project.name}</div>
                    <div className="lh-project-foot"><span>Opened {formatRelative(project.updatedAt)}</span><span className="lh-project-btn">Resume</span></div>
                  </article>
                ))}
                <article className="lh-project is-new" onClick={onNewProject} role="button" tabIndex={0} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onNewProject(); } }}>
                  <strong><Plus size={14} weight="bold" /> New project</strong>
                  <span>Pick a target, name it, start.</span>
                </article>
              </div>
            )}
          </section>
        </section>

        <aside className="lh-side">
          <div className="lh-side-card lh-daily">
            <div className="lh-side-meta">Daily challenge · <time dateTime={dailyChallenge?.dateKey}>{dailyChallenge?.dateKey}</time></div>
            <div className="lh-daily-name">{dailyChallenge?.title ?? 'Daily challenge'}</div>
            <small>{dailyChallenge?.premise.split(/(?<=[.!?])\s/)[0]}</small>
            <p role={dailyChallenge?.completed ? 'status' : undefined}>{dailyChallenge?.completed ? `Completed · +${dailyChallenge.xp} XP` : `+${dailyChallenge?.xp ?? 0} XP · Arduino Uno`}</p>
            <RouteButton className="lh-cta" onNavigate={onStartChallenge}>{dailyChallenge?.completed ? 'Practice again' : 'Start challenge'}<ArrowRight size={16} weight="bold" aria-hidden="true" /></RouteButton>
          </div>

          <div className="lh-side-card lh-level">
            <div className="lh-ring" aria-label={`Level ${level}, ${current} of ${total} XP`}>
              <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
                <circle className="lh-ring-bg" cx="28" cy="28" r="24" />
                <circle className="lh-ring-fg" cx="28" cy="28" r="24" strokeDasharray={ringCircumference} strokeDashoffset={ringOffset} />
              </svg>
              <div className="lh-ring-num">{level}</div>
            </div>
            <div className="lh-level-txt">
              <strong>Level {level}</strong>
              <span><Lightning size={11} weight="fill" /> {xp} XP · {total - current} to next</span>
            </div>
          </div>

          <StreakCard progress={progress} />
        </aside>
      </div>}
    </main>
  );
}

export const STREAK_KEY = 'firmware-academy:streak:v1';
export type StreakState = { lastActiveDay: string; count: number; weekly: string[] };

function todayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function daysBetween(a: string, b: string) {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  const ta = Date.UTC(ay, am - 1, ad);
  const tb = Date.UTC(by, bm - 1, bd);
  return Math.round((tb - ta) / 86_400_000);
}

function loadStreak(): StreakState {
  try {
    const raw = localStorage.getItem(STREAK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.count === 'number' && typeof parsed.lastActiveDay === 'string') {
        return { lastActiveDay: parsed.lastActiveDay, count: parsed.count, weekly: Array.isArray(parsed.weekly) ? parsed.weekly : [] };
      }
    }
  } catch { /* storage unavailable */ }
  return { lastActiveDay: '', count: 0, weekly: [] };
}

function persistStreak(state: StreakState) {
  try {
    const previousClock: string = JSON.parse(localStorage.getItem(STREAK_KEY + ':updated_at') || '"1970-01-01T00:00:00.000Z"');
    const clock = new Date(Math.max(Date.now(), (Date.parse(previousClock) || 0) + 1)).toISOString();
    localStorage.setItem(STREAK_KEY, JSON.stringify(state));
    localStorage.setItem(STREAK_KEY + ':updated_at', JSON.stringify(clock));
    notifyLearningStorage(STREAK_KEY);
  } catch { /* ignore */ }
}

function updateStreak(previous: StreakState, completedSteps: string[], today = todayKey()): StreakState {
  if (completedSteps.length === 0) return previous;
  if (previous.lastActiveDay === today) return previous;
  const gap = previous.lastActiveDay ? daysBetween(previous.lastActiveDay, today) : null;
  const count = gap === 1 || gap === 0 ? previous.count + 1 : 1;
  const weekly = [...previous.weekly, today].slice(-7);
  const next: StreakState = { lastActiveDay: today, count, weekly };
  persistStreak(next);
  return next;
}

/** Daily activities and lessons share the same once-per-local-day streak. */
export function markStreakHit(dateKey = todayKey()): StreakState {
  const previous = loadStreak();
  // A delayed sync of yesterday's result must never move the streak backwards.
  if (previous.lastActiveDay > dateKey) return previous;
  return updateStreak(previous, ['daily-challenge'], dateKey);
}

function StreakCard({ progress }: { progress: LearningProgress }) {
  const [state, setState] = useState<StreakState>(loadStreak);
  useEffect(() => subscribeLearningStorage(key => {
    if (key === STREAK_KEY) setState(loadStreak());
  }), []);
  useEffect(() => { setState(updateStreak(loadStreak(), progress.completedSteps)); }, [progress.completedSteps.length]);
  const today = new Date();
  const dayLabels = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const todayIso = todayKey(today);
  const hits = new Set(state.weekly);
  const days = Array.from({ length: 7 }, (_, index) => {
    const d = new Date();
    d.setDate(today.getDate() - (6 - index));
    const iso = todayKey(d);
    return { iso, dow: d.getDay(), hit: hits.has(iso), isToday: iso === todayIso };
  });
  return (
    <div className="lh-side-card lh-streak">
      <div className="lh-streak-top">
        <strong>{state.count}<span>day streak</span></strong>
        <em>This week</em>
      </div>
      <div className="lh-week" aria-label="Last seven days">
        {days.map((day, index) => (
          <div key={index}>
            <i className={day.isToday ? 'is-today' : day.hit ? 'is-hit' : ''} aria-label={dayLabels[day.dow]}>{letters[day.dow]}</i>
            <b>{dayLabels[day.dow]}</b>
          </div>
        ))}
      </div>
    </div>
  );
}
