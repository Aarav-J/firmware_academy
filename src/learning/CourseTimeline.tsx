import { ArrowRight, BookOpen, CaretDown, Check, CheckCircle, Code, Cpu, Lightbulb, Lock, Path, SlidersHorizontal } from '@phosphor-icons/react';
import { useRef, useState, useEffect } from 'react';
import { stepKey } from './types';
import type { Course, LearningProgress, Lesson, LessonStep } from './types';
import './course-timeline.css';

const stepKinds: { kind: LessonStep['kind']; label: string; Icon: typeof BookOpen }[] = [
  { kind: 'read', label: 'Read', Icon: BookOpen },
  { kind: 'explore', label: 'Explore', Icon: SlidersHorizontal },
  { kind: 'predict', label: 'Predict', Icon: Lightbulb },
  { kind: 'circuit', label: 'Circuit', Icon: Path },
  { kind: 'exercise', label: 'Code', Icon: Code },
];

type CourseOption = {
  id: string;
  title: string;
  board: string;
  blurb: string;
  locked: boolean;
};

const ALL_COURSES: CourseOption[] = [
  { id: 'arduino', title: 'Arduino Uno', board: 'ATmega328P', blurb: 'Turn familiar C statements into a reaction-time game you can simulate first, then wire and flash on an Arduino Uno.', locked: false },
  { id: 'stm32', title: 'Bare-metal STM32', board: 'STM32F4 Discovery', blurb: 'Drop the libraries. Configure clocks, GPIO and peripherals by writing registers directly.', locked: true },
  { id: 'zephyr', title: 'Zephyr RTOS on STM32', board: 'STM32F4 Discovery', blurb: 'Devicetree, threads and the driver model. Build firmware the way production teams do.', locked: true },
];

function CourseSelector({ courses, currentId, coursePct }: { courses: CourseOption[]; currentId: string; coursePct: number }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = courses.find(c => c.id === currentId) ?? courses[0];

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  return (
    <div className="ct-course-selector" ref={ref}>
      <button
        className="ct-course-toggle"
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        aria-haspopup="listbox"
      >
        <span className="ct-course-toggle-content">
          <span className="ct-course-toggle-title">{current.title}</span>
          <span className="ct-course-toggle-board">{current.board}</span>
        </span>
        <span className="ct-course-toggle-progress">
          <span className="ct-course-toggle-pct">{coursePct}%</span>
          <span className="ct-course-toggle-track"><span style={{ width: `${coursePct}%` }} /></span>
        </span>
        <CaretDown size={16} className={`ct-course-toggle-caret${open ? ' ct-open' : ''}`} />
      </button>
      {open && (
        <ul className="ct-course-menu" role="listbox" aria-label="Select a course">
          {courses.map((c, i) => (
            <li key={c.id} role="option" aria-selected={c.id === currentId} aria-disabled={c.locked}>
              <button
                className={`ct-course-option${c.id === currentId ? ' ct-course-option-current' : ''}${c.locked ? ' ct-course-option-locked' : ''}`}
                type="button"
                disabled={c.locked}
                onClick={() => { if (!c.locked) setOpen(false); }}
              >
                <span className="ct-course-option-num">{String(i + 1).padStart(2, '0')}</span>
                <span className="ct-course-option-content">
                  <strong>{c.title}</strong>
                  <span>{c.board}</span>
                </span>
                {c.locked && <span className="ct-course-option-badge"><Lock size={12} /> Coming soon</span>}
                {c.id === currentId && <Check size={16} className="ct-course-option-check" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function CourseTimeline({ course, progress, onOpenLesson, signedOut = false }: {
  course: Course;
  progress: LearningProgress;
  onOpenLesson: (lessonId: string) => void;
  signedOut?: boolean;
}) {
  const completedSteps = new Set(progress.completedSteps);
  const lessons = course.units.flatMap(unit => unit.lessons);
  const completedStepCount = (lesson: Lesson) => lesson.steps.reduce(
    (count, step) => count + Number(completedSteps.has(stepKey(lesson.id, step.id))), 0,
  );
  const isComplete = (lesson: Lesson) => lesson.steps.length > 0 && completedStepCount(lesson) === lesson.steps.length;
  const completedLessons = lessons.filter(isComplete).length;
  const currentLesson = lessons.find(lesson => lesson.id === progress.lessonId)
    ?? lessons.find(lesson => !isComplete(lesson))
    ?? lessons[0];
  const hasStarted = lessons.some(lesson => completedStepCount(lesson) > 0);
  const currentComplete = currentLesson ? isComplete(currentLesson) : false;
  const coursePct = lessons.length ? Math.round(completedLessons / lessons.length * 100) : 0;

  return (
    <main className="ct-page">
      <header className="ct-hero">
        <p className="ct-eyebrow"><Path size={14} aria-hidden="true" /> THE FIRMWARE TRACK</p>
        <h1>Learn firmware from the pins up.</h1>
        <p>Three tracks on one path: start with the Arduino core, then drop to bare-metal registers and RTOS on STM32. Every unit pairs an interactive explanation with an exercise that compiles and runs on a real simulated chip.</p>
      </header>

      <CourseSelector courses={ALL_COURSES} currentId="arduino" coursePct={coursePct} />

      {currentLesson && (
        <div className="ct-start">
          <button className="ct-primary" type="button" onClick={() => onOpenLesson(currentLesson.id)}>
            {signedOut ? 'Sign in to start' : currentComplete ? 'Review lesson' : hasStarted ? 'Continue learning' : 'Start learning'}
            <ArrowRight size={18} aria-hidden="true" />
          </button>
          <span className="ct-start-caption">
            <span>{currentComplete ? 'Revisit' : hasStarted ? 'Pick up with' : 'First up'}</span>
            <strong>{currentLesson.title}</strong>
          </span>
          <span className="ct-start-audience"><Cpu size={14} aria-hidden="true" />{course.audience}</span>
        </div>
      )}

      <section className="ct-curriculum" aria-labelledby="ct-path-title">
        <div className="ct-path-heading">
          <div><h2 id="ct-path-title">Your learning path</h2><p>Small steps, with room to experiment.</p></div>
          <span>{lessons.length} {lessons.length === 1 ? 'lesson' : 'lessons'} available now</span>
        </div>
        <ol className="ct-units">
          {course.units.map((unit, unitIndex) => {
            const available = unit.lessons.length > 0;
            const unitComplete = available && unit.lessons.every(isComplete);
            const unitCompletedCount = unit.lessons.filter(isComplete).length;
            const unitPct = available ? Math.round(unitCompletedCount / unit.lessons.length * 100) : 0;
            const status = !available ? 'Planned' : unitComplete ? 'Complete' : unitCompletedCount > 0 || unit.lessons.some(lesson => lesson.id === currentLesson?.id) ? 'In progress' : 'Not started';
            return (
              <li className="ct-unit" key={unit.id}>
                <details className="ct-unit-details" open={available && unitIndex === 0}>
                  <summary className="ct-unit-summary">
                    <span className="ct-unit-num">{String(unitIndex + 1).padStart(2, '0')}</span>
                    <span className="ct-unit-heading">
                      <span className="ct-unit-title">{unit.title}</span>
                      <span className="ct-unit-meta">{available ? `${unit.lessons.length} lessons · ${unit.lessons.filter(lesson => lesson.steps.some(step => step.kind === 'exercise' || step.kind === 'project' || step.kind === 'circuit')).length} exercises` : unit.description}</span>
                    </span>
                    <span className="ct-unit-progress-track"><span style={{ width: `${unitPct}%` }} /></span>
                    <span className={`ct-unit-status ct-unit-status-${status.replace(/\s+/g, '-').toLowerCase()}`}>{status}</span>
                    <CaretDown className="ct-disclosure" size={16} aria-hidden="true" />
                  </summary>
                  {available ? (
                    <ol className="ct-lessons">
                      {unit.lessons.map((lesson, lessonIndex) => {
                        const done = isComplete(lesson);
                        const stepCount = completedStepCount(lesson);
                        const current = lesson.id === currentLesson?.id;
                        const action = signedOut ? 'Sign in to start' : done ? 'Review' : stepCount > 0 ? 'Continue' : 'Open';
                        return (
                          <li key={lesson.id}>
                            <button
                              className={`ct-lesson${current ? ' ct-lesson-current' : ''}${done ? ' ct-lesson-complete' : ''}`}
                              type="button"
                              onClick={() => onOpenLesson(lesson.id)}
                              aria-label={`${action} ${lesson.title}${done ? ', completed' : ''}`}
                              aria-current={current ? 'step' : undefined}
                            >
                              <span className="ct-lesson-dot" aria-hidden="true">{done ? <Check size={11} weight="bold" /> : null}</span>
                              <span className="ct-lesson-kinds" aria-hidden="true">{stepKinds.filter(({ kind }) => lesson.steps.some(step => step.kind === kind)).map(({ kind, Icon }) => <Icon key={kind} size={13} />)}</span>
                              <span className="ct-lesson-content">
                                <span className="ct-lesson-title-line"><strong>{unitIndex + 1}.{lessonIndex + 1} {lesson.title}</strong>{current && hasStarted && !done && <span className="ct-lesson-status ct-status-current">You're here</span>}</span>
                                <span className="ct-lesson-description">{lesson.description}</span>
                                {signedOut && <span className="ct-lesson-sign-in">Sign in to start</span>}
                              </span>
                              <span className={`ct-lesson-stat${done ? ' ct-status-complete' : current ? ' ct-status-current' : ''}`}>{done ? 'Done' : current ? 'In progress' : ''}</span>
                              {!signedOut && <span className="ct-lesson-action">{action}</span>}
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  ) : (
                    <div className="ct-planned-content">
                      <p>{unit.description}</p>
                      {unit.plannedTopics && unit.plannedTopics.length > 0 && <ul>{unit.plannedTopics.map(topic => <li key={topic}>{topic}</li>)}</ul>}
                      <p className="ct-planned-caption">This unit is on the roadmap. Lessons aren't available yet.</p>
                    </div>
                  )}
                </details>
              </li>
            );
          })}
        </ol>
      </section>
    </main>
  );
}
