import { useEffect, useRef } from 'react';
import { BookOpen } from '@phosphor-icons/react';
import type { Lesson } from './types';

/** Deliberately never mounts Workbench or receives progress-writing callbacks. */
export function LessonPreview({ lesson, stepId, onStep, onSignIn }: {
  lesson: Lesson;
  stepId: string;
  onStep: (stepId: string) => void;
  onSignIn: () => void;
}) {
  const step = lesson.steps.find(item => item.id === stepId) ?? lesson.steps[0];
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [step.id]);
  return <>
    <aside className="academy-preview-banner" aria-label="Read-only preview">
      <div><strong>Read-only lesson preview</strong><span>Code submission and the simulator require an account. Previewing earns no XP and does not save progress.</span></div>
      <button className="primary-button" onClick={onSignIn}>Sign in to start</button>
    </aside>
    <main id="academy-content" className="academy-preview-content" tabIndex={-1}>
      <nav className="academy-preview-steps" aria-label="Preview lesson steps">{lesson.steps.map((part, index) => <button className="secondary-button" key={part.id} aria-current={part.id === step.id ? 'step' : undefined} onClick={() => onStep(part.id)}>{index + 1}. {part.title}</button>)}</nav>
      <p className="academy-back-link"><BookOpen size={16} />{lesson.title}</p>
      <h1 ref={heading} tabIndex={-1}>{step.title}</h1>
      {step.kind === 'predict' ? <p>{step.prompt}</p> : step.kind === 'project' ? <p>{step.description}</p> : step.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      {step.kind === 'predict' && <section aria-label="Prediction preview"><h2>Think it through</h2><ul>{step.options.map(option => <li key={option.id}>{option.label}</li>)}</ul><p>Sign in to submit an answer and check your understanding.</p></section>}
      {(step.kind === 'exercise' || step.kind === 'project') && <section aria-label="Exercise preview"><h2>Starter code</h2><pre><code>{step.starterCode}</code></pre><h2>What to make happen</h2><ul>{step.goals.map(goal => <li key={goal.id}>{goal.label}</li>)}</ul></section>}
      {step.kind === 'circuit' && <p>Sign in to connect the circuit and check your work.</p>}
    </main>
  </>;
}
