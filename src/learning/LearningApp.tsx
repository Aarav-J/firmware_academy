import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { ArrowCounterClockwise, ArrowLeft, ArrowRight, BookOpen, CaretDown, CheckCircle, Code, GithubLogo, GoogleLogo, Lightbulb, List, Moon, Pause, Play, Question, SignOut, Sun, UserCircle, X } from '@phosphor-icons/react';
import { arduinoCourse } from './course';
import { CourseTimeline } from './CourseTimeline';
import { LessonContent } from './LessonContent';
import { HardwareDiagramView } from './hardware-diagrams';
import { PaneDivider } from './PaneDivider';
import { Landing } from './Landing';
import { LearnerHome } from './LearnerHome';
import { SignInPrompt } from './SignInPrompt';
import { ShortcutHelp } from './ShortcutHelp';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';
import { LessonPreview } from './LessonPreview';
import { LocalMigrationNotice, useLocalMigrationNotice } from './LocalMigrationNotice';
import { ProjectsHome } from './ProjectsHome';
import { findProject, touchProject } from './projects';
import type { SavedProject } from './projects';
import { CircuitActivity } from './CircuitActivity';
import { decodeCircuitDraft } from './circuit-model';
import type { CircuitDraft } from './circuit-types';
import { assessExercise } from './assessment';
import { availableVariants, chosenVariant, hintKey, HINT_FAILURE_BUDGET, revealHintAfterFailures, selectVariant, variantContent, variantLabels } from './difficulty-variants';
import { asExerciseStep } from './project-step';
import { CapstoneCompletion } from './CapstoneCompletion';
import { ChallengeEvidence, challengeExercise, type Challenge } from './daily-challenge';
import { completeDailyChallenge, dailyChallengeStorageKey } from './dailyChallengeSync';
import { useDailyChallenge } from './useDailyChallenge';
import { courseLessons, decodeProgress, lessonComplete, PROGRESS_STORAGE_KEY, resumeStep } from './progress';
import { AUTH_RETURN_HASH_KEY, avatarUrl, displayName, signInWithProvider, signOut, supabase, supabaseConfigured } from './auth';
import { initProgressSync, type ProgressSyncController } from './progressSync';
import { stepKey } from './types';
import type { ExerciseStep, ProjectStep, ExerciseVariant, GoalResult, LearningWorkspace, Lesson, WorkbenchControls, WorkbenchObservation } from './types';
import './learning.css';

const Workbench = lazy(() => import('../App'));
const lessons = courseLessons(arduinoCourse);
const kindLabels = { read: 'Learn', explore: 'Visual', predict: 'Test', circuit: 'Practice', exercise: 'Build', project: 'Capstone' };
type Route = { view: 'landing' | 'home' | 'course' | 'projects' | 'challenge' } | { view: 'project'; projectId: string } | { view: 'lesson'; lessonId: string; stepId: string };

function currentRoute(): Route {
  if (location.hash === '#/home') return { view: 'home' };
  if (location.hash === '#/challenge') return { view: 'challenge' };
  if (location.hash === '#/projects' || location.hash === '#/workbench') return { view: 'projects' };
  const projectMatch = /^#\/projects\/([^/]+)$/.exec(location.hash);
  if (projectMatch) return { view: 'project', projectId: projectMatch[1] };
  if (location.hash === '#/course') return { view: 'course' };
  const match = /^#\/learn\/([^/]+)\/([^/]+)$/.exec(location.hash);
  const lesson = match && lessons.find(item => item.id === match[1]);
  if (lesson && (match[2] === 'complete' || lesson.steps.some(step => step.id === match[2]))) {
    return { view: 'lesson', lessonId: lesson.id, stepId: match[2] };
  }
  return { view: 'landing' };
}

function readProgress() {
  try { return decodeProgress(arduinoCourse, localStorage.getItem(PROGRESS_STORAGE_KEY)); }
  catch { return decodeProgress(arduinoCourse, null); }
}

function restoreAuthRoute() {
  let hash = '';
  try {
    hash = sessionStorage.getItem(AUTH_RETURN_HASH_KEY) ?? '';
    if (hash) sessionStorage.removeItem(AUTH_RETURN_HASH_KEY);
  } catch { /* ignore */ }
  const cleanUrl = window.location.origin + window.location.pathname + (hash || window.location.hash || '#/course');
  if (window.location.search.includes('code=') || window.location.search.includes('error=')) {
    history.replaceState(null, '', cleanUrl);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else if (hash && window.location.hash !== hash) {
    window.location.hash = hash;
  }
}

function initialTheme() {
  try {
    const saved = localStorage.getItem('firmware-academy:theme');
    if (saved === 'dark' || saved === 'light') return saved === 'dark';
  } catch { /* System preference remains available without storage. */ }
  return matchMedia('(prefers-color-scheme: dark)').matches;
}

export default function LearningApp() {
  const [route, setRoute] = useState<Route>(currentRoute);
  const [progress, setProgress] = useState(readProgress);
  const [dark, setDark] = useState(initialTheme);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [syncError, setSyncError] = useState(false);
  const syncRef = useRef<ProgressSyncController | null>(null);
  const progressRef = useRef(progress);
  progressRef.current = progress;
  const [authLoading, setAuthLoading] = useState(supabaseConfigured);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const daily = useDailyChallenge(authUser?.id ?? null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [promptDismissed, setPromptDismissed] = useState(false);
  const [promptRequested, setPromptRequested] = useState(false);
  const [previewLessonId, setPreviewLessonId] = useState<string | null>(null);
  const migrationNotice = useLocalMigrationNotice(!!authUser);
  const headingRef = useRef<HTMLDivElement>(null);
  const outlineRef = useRef<HTMLElement>(null);
  const outlineButton = useRef<HTMLButtonElement>(null);
  const requestedLesson = route.view === 'lesson' ? lessons.find(item => item.id === route.lessonId)! : null;
  const lesson = authUser ? requestedLesson : null;
  const requiresAccount = route.view === 'lesson' || route.view === 'projects' || route.view === 'project' || route.view === 'home' || route.view === 'challenge';
  const signedOutProtected = requiresAccount && !authLoading && !authUser;
  const preview = signedOutProtected && requestedLesson && previewLessonId === requestedLesson.id;
  const showPrompt = signedOutProtected && !promptDismissed && (!preview || promptRequested);
  const unit = lesson ? arduinoCourse.units.find(item => item.lessons.includes(lesson)) : undefined;
  const step = lesson && route.view === 'lesson' ? lesson.steps.find(item => item.id === route.stepId) ?? lesson.steps[0] : null;
  const capstone = lesson?.steps.findLast(part => part.kind === 'project');
  const complete = lesson && route.view === 'lesson' && route.stepId === 'complete' && (lessonComplete(lesson, progress) || (capstone && progress.completedSteps.includes(stepKey(lesson.id, capstone.id))));

  useEffect(() => {
    if (!supabase) return;
    const controller = initProgressSync({
      supabase,
      getLocal: () => progressRef.current,
      setLocal: value => setProgress({ ...value, circuits: value.circuits ?? {} }),
      onError: () => setSyncError(true),
      onSynced: () => setSyncError(false),
    });
    syncRef.current = controller;
    let alive = true;
    let authEventSeen = false;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!alive || authEventSeen) return;
      setAuthUser(data.session?.user ?? null);
      controller.onSignIn(data.session?.user ?? null);
      setAuthError(error?.message ?? null);
      setAuthLoading(false);
      if (data.session?.user) restoreAuthRoute();
    }).catch(error => {
      if (!alive || authEventSeen) return;
      setAuthError(error instanceof Error ? error.message : 'Unable to restore your session.');
      setAuthLoading(false);
    });
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!alive) return;
      authEventSeen = true;
      setAuthUser(session?.user ?? null);
      controller.onSignIn(session?.user ?? null);
      setAuthLoading(false);
      setAuthError(null);
      if (session?.user) restoreAuthRoute();
    });
    return () => {
      alive = false;
      subscription.subscription.unsubscribe();
      controller.dispose();
      syncRef.current = null;
    };
  }, []);

  useEffect(() => {
    const update = () => { setRoute(currentRoute()); setOutlineOpen(false); setPromptDismissed(false); setPromptRequested(false); };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (authUser && route.view === 'landing') { location.hash = '#/home'; }
  }, [authLoading, authUser, route.view]);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try { localStorage.setItem('firmware-academy:theme', dark ? 'dark' : 'light'); } catch { /* Theme still works for this visit. */ }
  }, [dark]);

  useEffect(() => {
    // Preserve the legacy migration source for signed-in users; guests still save locally.
    if (authUser) return;
    try { localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(progress)); setStorageError(false); }
    catch { setStorageError(true); }
  }, [progress, authUser]);

  useEffect(() => {
    syncRef.current?.push(progress);
  }, [progress]);

  useEffect(() => {
    if (!lesson || !step || complete) return;
    setProgress(previous => previous.lessonId === lesson.id && previous.stepId === step.id ? previous : { ...previous, lessonId: lesson.id, stepId: step.id });
  }, [lesson?.id, step?.id, complete]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    headingRef.current?.focus({ preventScroll: true });
    document.title = lesson ? `${lesson.title} | Firmware Academy` : route.view === 'challenge' ? `${daily.challenge.title} · Daily challenge | Firmware Academy` : route.view === 'project' || route.view === 'projects' ? 'Projects | Firmware Academy' : route.view === 'course' ? 'Arduino fundamentals | Firmware Academy' : 'Firmware Academy — Make code do something';
  }, [route.view, lesson?.id, route.view === 'lesson' ? route.stepId : '', daily.challenge.id]);

  useEffect(() => {
    if (!outlineOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!outlineRef.current?.contains(event.target as Node) && !outlineButton.current?.contains(event.target as Node)) setOutlineOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOutlineOpen(false); outlineButton.current?.focus(); }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', escape); };
  }, [outlineOpen]);

  function go(hash: string) {
    setOutlineOpen(false);
    if (location.hash === hash) { setRoute(currentRoute()); setPromptDismissed(false); }
    else location.hash = hash;
  }

  const lessonWorkbenchActive = !!lesson && (step?.kind === 'exercise' || step?.kind === 'project') && !complete;
  const workbenchActive = !!authUser && (lessonWorkbenchActive || route.view === 'challenge' || route.view === 'project');
  const workspaceSelector = route.view === 'project' ? '.academy-free-workbench' : '.academy-exercise-workspace';
  const runSelector = route.view === 'project'
    ? '.academy-free-workbench .run-controls button.primary-button'
    : '.academy-exercise-controls button[aria-label="Build and run sketch"]';
  const shortcutsBlocked = shortcutHelpOpen || showPrompt;
  useKeyboardShortcuts({
    'g h': shortcutsBlocked ? undefined : () => go('#/home'),
    'g c': shortcutsBlocked ? undefined : () => go('#/course'),
    'g p': shortcutsBlocked ? undefined : () => go('#/projects'),
    'g d': shortcutsBlocked ? undefined : () => go('#/challenge'),
    '?': shortcutsBlocked ? undefined : () => setShortcutHelpOpen(true),
    Escape: () => {
      if (shortcutHelpOpen) setShortcutHelpOpen(false);
      else if (showPrompt) { setPromptDismissed(true); setPromptRequested(false); }
      else if (outlineOpen) { setOutlineOpen(false); outlineButton.current?.focus(); }
    },
    // Look up mounted controls at keypress time: loading, missing projects, and
    // challenge results have no controls and must remain silent no-ops.
    r: workbenchActive && !shortcutsBlocked ? () => document.querySelector<HTMLButtonElement>(runSelector)?.click() : undefined,
    '.': workbenchActive && !shortcutsBlocked ? () => {
      const serialTab = document.querySelector<HTMLButtonElement>(`${workspaceSelector} #serial-tab`);
      const drawer = document.querySelector(`${workspaceSelector} .output-drawer-toggle`);
      // Selecting an already-open Serial tab toggles it closed; avoid that.
      // Standalone project consoles have no collapsible drawer.
      if (serialTab?.getAttribute('aria-selected') !== 'true' || (drawer && drawer.getAttribute('aria-expanded') !== 'true')) serialTab?.click();
    } : undefined,
    '[': lessonWorkbenchActive && !shortcutsBlocked ? () => {
      const previous = lesson.steps[lesson.steps.indexOf(step) - 1];
      if (previous) go(`#/learn/${lesson.id}/${previous.id}`);
    } : undefined,
    ']': lessonWorkbenchActive && !shortcutsBlocked ? () => {
      const next = lesson.steps[lesson.steps.indexOf(step) + 1];
      if (next) go(`#/learn/${lesson.id}/${next.id}`);
    } : undefined,
  });

  function openLesson(id: string) {
    const selected = lessons.find(item => item.id === id);
    if (selected) go(`#/learn/${selected.id}/${lessonComplete(selected, progress) ? selected.steps[0].id : resumeStep(selected, progress)}`);
  }

  function finishStep() {
    if (!lesson || !step) return;
    const key = stepKey(lesson.id, step.id);
    setProgress(previous => ({ ...previous, completedSteps: [...new Set([...previous.completedSteps, key])] }));
    const index = lesson.steps.indexOf(step);
    const next = lesson.steps[index + 1];
    go(`#/learn/${lesson.id}/${next?.id ?? 'complete'}`);
  }

  function answerPrediction(answer: string) {
    if (!lesson || !step || step.kind !== 'predict') return;
    const key = stepKey(lesson.id, step.id);
    setProgress(previous => ({ ...previous, predictions: { ...previous.predictions, [key]: answer }, completedSteps: answer === step.answerId ? previous.completedSteps : previous.completedSteps.filter(item => item !== key) }));
  }

  const nextLesson = lesson ? lessons[lessons.indexOf(lesson) + 1] : undefined;
  const stepIndex = lesson && step ? lesson.steps.indexOf(step) : 0;
  const key = lesson && step ? stepKey(lesson.id, step.id) : '';
  const unitIndex = unit ? arduinoCourse.units.indexOf(unit) : -1;
  const lessonIndex = unit && lesson ? unit.lessons.indexOf(lesson) : -1;
  const eyebrow = unitIndex >= 0 && lessonIndex >= 0 ? `UNIT ${unitIndex + 1} · LESSON ${lessonIndex + 1}` : '';
  const canContinue = step?.kind !== 'predict' || progress.predictions[key] === step.answerId;
  const completedLessonCount = lessons.filter(item => lessonComplete(item, progress)).length;
  const localXp = calculateLocalXp(progress.completedSteps, progress.predictions) + daily.xp;
  const activeLesson = lessons.find(item => item.id === progress.lessonId) ?? null;
  const activeStepId = activeLesson ? resumeStep(activeLesson, progress) : null;
  const activeLessonLink = authUser && activeLesson && progress.completedSteps.length > 0 ? { href: `#/learn/${activeLesson.id}/${activeStepId}`, label: activeLesson.title, title: `Resume ${activeLesson.title}` } : null;
  const shortcutButton = <button className="icon-button" aria-label="Keyboard shortcuts" aria-keyshortcuts="?" title="Keyboard shortcuts (?)" onClick={() => setShortcutHelpOpen(true)}><Question size={19} /></button>;
  const themeButton = <>{shortcutButton}<button className="icon-button academy-theme" onClick={() => setDark(value => !value)} aria-label={`Switch to ${dark ? 'light' : 'dark'} theme`} title={`Switch to ${dark ? 'light' : 'dark'} theme`}>{dark ? <Sun size={19} /> : <Moon size={19} />}</button></>;
  const authMenu = <AuthMenu user={authUser} loading={authLoading} error={authError} onError={setAuthError} completedLessons={completedLessonCount} totalLessons={lessons.length} xp={localXp} />;

  return (
    <div className={`academy-app${lesson ? ' academy-in-lesson' : ''}${(lesson && (step?.kind === 'exercise' || step?.kind === 'project') && !complete) || route.view === 'challenge' ? ' academy-exercise' : ''}`}>
      <a className="academy-skip" href="#academy-content" onClick={event => { event.preventDefault(); const content = document.getElementById('academy-content'); content?.setAttribute('tabindex', '-1'); content?.focus(); }}>Skip to content</a>
      {lesson && step ? (
        <header className="academy-lesson-header">
          <a className="academy-wordmark" href={authUser ? '#/home' : '#/course'} aria-label={authUser ? 'Back to Home' : 'Back to Arduino fundamentals'}><span className="academy-diamond" aria-hidden="true" /><strong>firmware<span>/academy</span></strong></a>
          <nav aria-label="Main navigation" className="academy-navigation academy-navigation-compact">{authUser && <a href="#/home" aria-current={route.view === 'home' ? 'page' : undefined} title="Home"><Lightbulb size={16} /></a>}<a href={activeLessonLink?.href ?? '#/course'} aria-current="page" title={activeLessonLink?.title ?? 'Course'}><BookOpen size={16} /></a><a href="#/projects" title="Projects"><Code size={16} /></a></nav>
          <a href="#/course" className="academy-back-to-course" title="Back to course"><ArrowLeft size={15} /><span>Course</span></a>
          <button ref={outlineButton} className="icon-button academy-outline-toggle" aria-label="Unit outline" title="Unit outline" aria-expanded={outlineOpen} aria-controls="academy-outline" onClick={() => setOutlineOpen(value => !value)}><List size={18} /></button>
          <strong className="academy-lesson-title" title={lesson.title}>{lesson.title}</strong>
          <nav className="academy-step-timeline" aria-label="Lesson steps">
            {lesson.steps.map((part, index) => {
              const done = progress.completedSteps.includes(stepKey(lesson.id, part.id));
              const current = part.id === step.id && !complete;
              return <button key={part.id} className={done ? 'is-complete' : undefined} onClick={() => go(`#/learn/${lesson.id}/${part.id}`)} aria-current={current ? 'step' : undefined} aria-label={`${kindLabels[part.kind]}: ${part.title}, step ${index + 1} of ${lesson.steps.length}${done ? ', completed' : ''}`} title={part.title}><span className="academy-timeline-marker" aria-hidden="true">{done ? <CheckCircle size={15} weight="fill" /> : index + 1}</span><span className="academy-timeline-label">{kindLabels[part.kind]}</span></button>;
            })}
          </nav>
          {themeButton}
          {authMenu}
        </header>
      ) : route.view === 'landing' ? null : (
        <header className="academy-header">
          <a className="academy-wordmark" href={authUser ? '#/home' : '#/'} aria-label="Firmware Academy home"><span className="academy-diamond" aria-hidden="true" /><strong>firmware<span>/academy</span></strong></a>
          <nav aria-label="Main navigation" className="academy-navigation">{authUser && <a href="#/home" aria-current={route.view === 'home' ? 'page' : undefined}><Lightbulb size={17} />Home</a>}{activeLessonLink ? <a href={activeLessonLink.href} aria-current={route.view === 'lesson' ? 'page' : undefined} title={activeLessonLink.title}><BookOpen size={17} /><span className="academy-nav-label">{activeLessonLink.label}</span></a> : <a href="#/course" aria-current={route.view === 'course' ? 'page' : undefined}><BookOpen size={17} />Learn</a>}<a href="#/projects" aria-current={route.view === 'projects' || route.view === 'project' ? 'page' : undefined}><Code size={17} />Projects</a></nav>
          {themeButton}
          {authMenu}
        </header>
      )}
      {route.view === 'landing' && <div className="academy-landing-shortcuts">{shortcutButton}</div>}
      {shortcutHelpOpen && <ShortcutHelp onClose={() => setShortcutHelpOpen(false)} />}
      {storageError && <div className="academy-storage-notice" role="status">Browser storage is unavailable. You can keep learning, but progress and code may not survive a reload.</div>}
      {syncError && <div className="academy-storage-notice" role="status">Cloud sync is paused. You can keep working locally; we’ll retry automatically.</div>}
      {daily.syncPending && <div className="academy-storage-notice" role="status">Daily challenge cloud sync is paused. Results are saved on this device; reconnect or return to this tab to retry.</div>}
      {route.view === 'landing' && <Landing dark={dark} onToggleTheme={() => setDark(value => !value)} />}
      {authLoading && (requiresAccount || route.view === 'home' || route.view === 'challenge') && <main id="academy-content" className="academy-gate-status" role="status">Checking your account…</main>}
      {signedOutProtected && !preview && <div className="academy-gate-status"><span>Sign in to start lessons, build projects, and use the simulator. The course outline is open to everyone.</span><button className="primary-button" onClick={() => setPromptDismissed(false)}>Sign in to start</button></div>}
      {showPrompt && <SignInPrompt destination={location.hash} onClose={() => { setPromptDismissed(true); setPromptRequested(false); }} onPreview={requestedLesson ? () => { setPreviewLessonId(requestedLesson.id); setPromptRequested(false); } : undefined} />}
      {preview && requestedLesson && route.view === 'lesson' && <LessonPreview lesson={requestedLesson} stepId={route.stepId} onStep={stepId => go(`#/learn/${requestedLesson.id}/${stepId}`)} onSignIn={() => { setPromptDismissed(false); setPromptRequested(true); }} />}
      {route.view === 'challenge' && !authLoading && authUser && <DailyChallengeRoute key={`${daily.challenge.dateKey}:${authUser?.id ?? 'guest'}`} challenge={daily.challenge} userId={authUser?.id ?? null} dark={dark} completed={!!daily.results[daily.challenge.dateKey]} onHome={() => go('#/home')} />}
      {route.view === 'home' && authUser && <LearnerHome dailyChallenge={{ ...daily.challenge, completed: !!daily.results[daily.challenge.dateKey] }} onStartChallenge={() => go('#/challenge')} notice={migrationNotice.pending ? <LocalMigrationNotice onDismiss={migrationNotice.dismiss} /> : undefined} course={arduinoCourse} progress={progress} xp={localXp} completedLessons={completedLessonCount} onContinueLesson={(selected, stepId) => go(`#/learn/${selected.id}/${stepId}`)} onOpenCourse={() => go('#/course')} onOpenProject={id => go(`#/projects/${id}`)} onNewProject={() => go('#/projects')} displayName={displayName(authUser)} />}
      {(route.view === 'course' || (signedOutProtected && !preview)) && <main id="academy-content" className="academy-course" ref={headingRef} tabIndex={-1}><CourseTimeline course={arduinoCourse} progress={progress} onOpenLesson={openLesson} signedOut={!authUser} /></main>}
      {route.view === 'projects' && authUser && <main id="academy-content" className="academy-projects" ref={headingRef} tabIndex={-1}><ProjectsHome onOpen={id => go(`#/projects/${id}`)} /></main>}
      {route.view === 'project' && authUser && <ProjectWorkbenchRoute projectId={route.projectId} dark={dark} onMissing={() => go('#/projects')} />}
      {lesson && step && <>
        {outlineOpen && <nav ref={outlineRef} id="academy-outline" className="academy-outline" aria-label="Lesson outline"><div><strong>{unit?.title}</strong><button className="icon-button" aria-label="Close course outline" onClick={() => { setOutlineOpen(false); outlineButton.current?.focus(); }}><X size={18} /></button></div>{unit?.lessons.map(item => <div className="academy-outline-lesson" key={item.id}><button onClick={() => openLesson(item.id)} aria-current={item.id === lesson.id ? 'page' : undefined}>{lessonComplete(item, progress) ? <CheckCircle size={18} /> : <BookOpen size={18} />}{item.title}</button>{item.id === lesson.id && item.steps.map(part => <button className="academy-outline-step" key={part.id} onClick={() => go(`#/learn/${item.id}/${part.id}`)} aria-current={part.id === step.id && !complete ? 'step' : undefined}>{progress.completedSteps.includes(stepKey(item.id, part.id)) ? <CheckCircle size={14} /> : <span className="academy-step-dot" />}{part.title}</button>)}</div>)}<a href="#/course">View full course roadmap <ArrowRight size={16} /></a><a href="#/projects">Open Projects <Code size={16} /></a></nav>}
        {complete ? <main id="academy-content" className="academy-completion" ref={headingRef} tabIndex={-1}>{capstone ? <CapstoneCompletion step={capstone} source={progress.drafts[stepKey(lesson.id, capstone.id)] ?? capstone.starterCode} xp={calculateLocalXp([stepKey(lesson.id, capstone.id)], {})} nextLabel={nextLesson ? `Next: ${nextLesson.title}` : 'Back to course'} onNext={() => nextLesson ? openLesson(nextLesson.id) : go('#/course')} onReview={() => go(`#/learn/${lesson.id}/${capstone.id}`)} /> : <><CheckCircle size={52} weight="duotone" /><p>Lesson complete</p><h1>{lesson.title}</h1><p>{lesson.description}</p><div className="academy-completion-summary"><strong>You worked through the whole loop.</strong><span>{lesson.steps.some(part => part.kind === 'exercise') ? 'Learned the concept, explored the model, made a prediction, and checked real firmware output.' : 'Learned the concept, explored the model, made a prediction, and checked your circuit and reasoning.'}</span></div><button className="primary-button" onClick={() => nextLesson ? openLesson(nextLesson.id) : go('#/course')}>{nextLesson ? `Next: ${nextLesson.title}` : 'Back to course'}<ArrowRight size={17} /></button><button className="text-button" onClick={() => go(`#/learn/${lesson.id}/${lesson.steps[0].id}`)}>Review this lesson</button></>}</main>
          : step.kind === 'circuit' ? <main id="academy-content" className="academy-circuit-activity" ref={headingRef} tabIndex={-1}><CircuitActivity key={key} step={step} draft={progress.circuits?.[key] ?? decodeCircuitDraft(step.scenario, null)} onChange={draft => setProgress(previous => ({ ...previous, circuits: { ...previous.circuits, [key]: draft }, completedSteps: previous.completedSteps.filter(item => item !== key) }))} onComplete={finishStep} /></main>
          : (step.kind === 'exercise' || step.kind === 'project') ? <ExerciseView key={key} lesson={lesson} step={step} eyebrow={eyebrow} variant={chosenVariant(step, progress, key)} onVariantChange={variant => setProgress(selectVariant(progress, key, step, variant, () => window.confirm('Switch difficulty and replace your edited draft with the new starter code? This cannot be undone.')))} hintsRevealed={!!progress.hintsRevealed[hintKey(key, chosenVariant(step, progress, key))]} onHintReveal={(variant, failures) => setProgress(previous => revealHintAfterFailures(previous, key, variant, failures))} source={progress.drafts[key] ?? variantContent(step, chosenVariant(step, progress, key)).starterCode} circuit={step.hardware ? progress.circuits?.[key] ?? decodeCircuitDraft(step.hardware, null) : undefined} dark={dark} onSourceChange={source => setProgress(previous => ({ ...previous, drafts: { ...previous.drafts, [key]: source }, completedSteps: previous.completedSteps.filter(item => item !== key) }))} onCircuitChange={draft => setProgress(previous => ({ ...previous, circuits: { ...previous.circuits, [key]: draft }, completedSteps: previous.completedSteps.filter(item => item !== key) }))} onContinue={finishStep} onBack={() => stepIndex ? go(`#/learn/${lesson.id}/${lesson.steps[stepIndex - 1].id}`) : go('#/course')} />
          : <><main id="academy-content" className={`academy-reader academy-reader-${step.kind}`} ref={headingRef} tabIndex={-1}><div className="academy-reading-context"><span className="academy-eyebrow">{eyebrow}</span><span>{kindLabels[step.kind]} · {stepIndex + 1} of {lesson.steps.length}</span></div><LessonContent key={key} lesson={lesson} step={step} answer={progress.predictions[key]} onAnswer={answerPrediction} /></main><footer className="academy-step-footer"><button className="secondary-button" onClick={() => stepIndex ? go(`#/learn/${lesson.id}/${lesson.steps[stepIndex - 1].id}`) : go('#/course')}><ArrowLeft size={17} />{stepIndex ? 'Back' : 'Course overview'}</button><button className="primary-button" disabled={!canContinue} onClick={finishStep}>{lesson.steps[stepIndex + 1]?.kind === 'project' ? 'Build the capstone' : lesson.steps[stepIndex + 1]?.kind === 'exercise' ? 'Try it in code' : lesson.steps[stepIndex + 1]?.kind === 'circuit' ? 'Try the circuit' : 'Continue'}<ArrowRight size={17} /></button></footer></>}
      </>}
    </div>
  );
}

export function calculateLocalXp(completedSteps: string[], predictions: Record<string, string>): number {
  let xp = 0;
  for (const key of completedSteps) {
    const [, stepId] = key.split('/');
    if (!stepId) continue;
    if (stepId === 'introduction') xp += 5;
    else if (stepId === 'explore') xp += 10;
    else if (stepId === 'predict') xp += 15;
    else if (stepId === 'exercise' || stepId === 'activity' || stepId === 'project') xp += 25;
    else xp += 10;
  }
  xp += Object.keys(predictions).length * 2;
  return xp;
}

function AuthMenu({ user, loading, error, onError, completedLessons, totalLessons, xp }: { user: User | null; loading: boolean; error: string | null; onError: (message: string | null) => void; completedLessons: number; totalLessons: number; xp: number }) {
  const name = displayName(user);
  const avatar = avatarUrl(user);
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    onError(null);
    try { await action(); }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'Authentication failed.'); }
    finally { setBusy(false); }
  }
  const progressPercent = totalLessons ? Math.round(completedLessons / totalLessons * 100) : 0;
  const statusSummary = user ? (
    <summary className="academy-status-summary" aria-label={`Signed in as ${name}`}>
      <span className="academy-progress-chip"><span>{completedLessons}/{totalLessons}</span><span className="academy-mini-progress" aria-hidden="true"><span style={{ width: `${progressPercent}%` }} /></span></span>
      <span className="academy-xp-pill" title="Local XP, cloud sync coming next">ϟ {xp.toLocaleString()} XP</span>
      <span className="academy-avatar-shell">{avatar ? <img src={avatar} alt="" /> : <UserCircle size={26} />}</span>
    </summary>
  ) : (
    <summary className="academy-status-summary academy-status-guest" aria-label="Sign in">
      <span className="academy-signin-label">Sign in</span>
      <UserCircle size={26} />
    </summary>
  );
  if (!supabaseConfigured) {
    return <details className="academy-auth-menu">{statusSummary}<div className="academy-auth-panel"><p>Sign-in is not configured on this instance. You can browse the course and open read-only lesson previews.</p></div></details>;
  }
  return <details className="academy-auth-menu">
    {statusSummary}
    <div className="academy-auth-panel">
      {user ? <>
        <div className="academy-auth-profile">{avatar ? <img src={avatar} alt="" /> : <UserCircle size={30} />}<div><strong>{name}</strong><span>{user.email}</span></div></div>
        <p><strong>{completedLessons}/{totalLessons}</strong> lessons complete · <strong>{xp.toLocaleString()} XP</strong> earned locally. Cloud sync comes next.</p>
        <button className="secondary-button" disabled={busy} onClick={() => run(signOut)}><SignOut size={16} />Sign out</button>
      </> : <>
        <p>Sign in to start lessons, build projects, and keep your progress with your account. The course outline and read-only previews are open to everyone.</p>
        <button className="secondary-button" disabled={busy || loading} onClick={() => run(() => signInWithProvider('github'))}><GithubLogo size={16} />Continue with GitHub</button>
        <button className="secondary-button" disabled={busy || loading} onClick={() => run(() => signInWithProvider('google'))}><GoogleLogo size={16} />Continue with Google</button>
      </>}
      {error && <p className="academy-auth-error" role="alert">{error}</p>}
    </div>
  </details>;
}

function CompactMenu({ label, accessibleLabel, className = '', children }: {
  label: ReactNode;
  accessibleLabel: string;
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const close = useCallback(() => {
    if (!ref.current) return;
    ref.current.open = false;
    ref.current.querySelector('summary')?.focus();
  }, []);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(event.target as Node)) ref.current.open = false;
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && ref.current?.open) close(); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [close]);
  return <details ref={ref} className={`academy-compact-menu ${className}`}><summary aria-label={accessibleLabel}>{label}<CaretDown size={13} /></summary><div className="academy-compact-menu-panel">{children(close)}</div></details>;
}

function WorkspaceLoading() {
  return <div className="academy-workspace-loading" role="status"><div /><div /><p>Opening your firmware workspace…</p></div>;
}

function ProjectWorkbenchRoute({ projectId, dark, onMissing }: { projectId: string; dark: boolean; onMissing: () => void }) {
  const [project, setProject] = useState<SavedProject | undefined>(() => findProject(projectId));
  useEffect(() => {
    const found = findProject(projectId);
    setProject(found);
    if (found) touchProject(found.id);
  }, [projectId]);
  if (!project) {
    return <main id="academy-content" className="academy-project-missing" tabIndex={-1}>
      <h1>Project not found</h1>
      <p>It may have been deleted on this device — projects are stored locally in this browser.</p>
      <button className="primary-button" onClick={onMissing}>Back to projects</button>
    </main>;
  }
  return <div id="academy-content" tabIndex={-1} className="academy-free-workbench">
    <div className="academy-workbench-intro">
      <a className="academy-back-link" href="#/projects"><ArrowLeft size={14} />All projects</a>
      <span className="academy-eyebrow">Project · locked environment</span>
      <h1>{project.name}</h1>
    </div>
    <Suspense fallback={<WorkspaceLoading />}><Workbench key={project.id} project={project} darkMode={dark} /></Suspense>
  </div>;
}

function DailyChallengeRoute({ challenge, userId, dark, completed, onHome }: { challenge: Challenge; userId: string | null; dark: boolean; completed: boolean; onHome: () => void }) {
  const draftKey = `${dailyChallengeStorageKey(userId)}:draft:${challenge.dateKey}`;
  const [source, setSource] = useState(() => {
    try { return localStorage.getItem(draftKey) ?? challenge.starterCode; }
    catch { return challenge.starterCode; }
  });
  const [outcome, setOutcome] = useState<{ passed: boolean; results: GoalResult[]; saving?: boolean; error?: string; synced?: boolean; awardedXp?: number } | null>(null);
  const evidence = useRef(new ChallengeEvidence());
  const mounted = useRef(true);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (outcome) resultHeading.current?.focus(); }, [!!outcome]);
  const step = useMemo(() => challengeExercise(challenge), [challenge]);
  const lesson = useMemo<Lesson>(() => ({ id: `daily-${challenge.dateKey}`, title: challenge.title, description: challenge.premise, durationMinutes: 5, steps: [step] }), [challenge, step]);
  const observe = useCallback((value: WorkbenchObservation) => evidence.current.observe(value), []);
  const assess = useCallback((_step: ExerciseStep | ProjectStep, value: WorkbenchObservation | null) => evidence.current.assess(challenge, value), [challenge]);

  async function checked(results: GoalResult[]) {
    const passed = results.length > 0 && results.every(result => result.passed);
    setOutcome({ passed, results, saving: passed });
    if (!passed) return;
    try {
      const completion = await completeDailyChallenge(challenge, { userId, supabase });
      if (mounted.current) setOutcome({ passed, results, synced: completion.synced, awardedXp: completion.awardedXp });
    } catch (error) {
      if (mounted.current) setOutcome({ passed, results, error: error instanceof Error ? error.message : 'Could not save this result. Free browser storage and try again.' });
    }
  }

  if (outcome) return <main id="academy-content" className="academy-completion academy-daily-result" tabIndex={-1}>
    <CheckCircle size={52} weight="duotone" />
    <p role="status">{outcome.saving ? 'Saving your result…' : outcome.error ? 'Result not saved' : outcome.passed ? 'Daily challenge complete' : 'Not there yet'}</p>
    <h1 ref={resultHeading} tabIndex={-1}>{challenge.title}</h1>
    <p>{outcome.passed && !outcome.error && !outcome.saving ? outcome.awardedXp ? `+${outcome.awardedXp} XP · streak updated` : `Completed · +${challenge.xp} XP already earned today` : challenge.premise}</p>
    {outcome.error ? <p role="alert">{outcome.error}</p> : <div className="academy-completion-summary">{outcome.results.map(result => <p key={result.id}>{result.detail}</p>)}</div>}
    {outcome.passed && !outcome.saving && !outcome.error && <p>{!userId ? 'Saved on this device. Guest rewards stay in this browser.' : outcome.synced ? 'Saved to your account.' : 'Saved on this device. Cloud sync will retry when you reconnect or return to this tab.'}</p>}
    {!outcome.passed && <button className="primary-button" onClick={() => { evidence.current = new ChallengeEvidence(); setOutcome(null); }}>Try again<ArrowRight size={17} /></button>}
    {outcome.error && <button className="primary-button" onClick={() => checked(outcome.results)}>Retry saving</button>}
    <button className="secondary-button" onClick={onHome}>Back to Home</button>
  </main>;

  return <>
    {completed && <div className="academy-storage-notice" role="status">Completed · +{challenge.xp} XP. You can practice again; rewards are granted only once today.</div>}
    <ExerciseView lesson={lesson} step={step} eyebrow={`${challenge.dateKey} · ${challenge.difficulty} · +${challenge.xp} XP`} source={source} dark={dark} onSourceChange={value => {
      evidence.current = new ChallengeEvidence();
      setSource(value);
      try { localStorage.setItem(draftKey, value); } catch { /* Completion saving reports storage failures separately. */ }
    }} onObserve={observe} assess={assess} onCheck={checked} onContinue={() => {}} onBack={onHome} dailyChallenge />
  </>;
}

export function ExerciseView({ lesson, step: input, eyebrow, source, circuit, dark, onSourceChange, onCircuitChange, onContinue, onBack, assess = assessExercise, onObserve, onCheck, dailyChallenge = false, variant = 'guided', onVariantChange, hintsRevealed = false, onHintReveal }: {
  lesson: Lesson;
  step: ExerciseStep | ProjectStep;
  eyebrow: string;
  source: string;
  circuit?: CircuitDraft;
  dark: boolean;
  onSourceChange: (source: string) => void;
  onCircuitChange?: (draft: CircuitDraft) => void;
  onContinue: () => void;
  onBack: () => void;
  assess?: typeof assessExercise;
  onObserve?: (observation: WorkbenchObservation) => void;
  onCheck?: (results: GoalResult[]) => void;
  dailyChallenge?: boolean;
  variant?: ExerciseVariant;
  onVariantChange?: (variant: ExerciseVariant) => void;
  hintsRevealed?: boolean;
  onHintReveal?: (variant: ExerciseVariant, failures: number) => void;
}) {
  const step = useMemo(() => asExerciseStep(input), [input]);
  const [results, setResults] = useState<GoalResult[]>([]);
  const [hints, setHints] = useState(0);
  const failures = useRef<Partial<Record<ExerciseVariant, number>>>({});
  const exerciseHints = variantContent(step, variant).hints ?? [];
  const [instructions, setInstructions] = useState(true);
  const [pane, setPane] = useState<'split' | 'code' | 'hardware'>('split');
  const [editorShare, setEditorShare] = useState(50);
  const [instructionsWidth, setInstructionsWidth] = useState(() => {
    const saved = Number(localStorage.getItem('firmware-academy:instructions-width') ?? 340);
    return Number.isFinite(saved) ? Math.min(620, Math.max(260, saved)) : 340;
  });
  const [controls, setControls] = useState<WorkbenchControls | null>(null);
  const [analogVoltage, setAnalogVoltage] = useState(step.analogInput?.min ?? 0);
  const [lastSerialCommand, setLastSerialCommand] = useState('');
  const observation = useRef<WorkbenchObservation | null>(null);
  const checkedSuccessfully = useRef(false);
  const previousBuildFailed = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const receiveObservation = useCallback((value: WorkbenchObservation) => {
    onObserve?.(value);
    const previous = observation.current;
    if (previous && ((!value.built && previous.built) || value.timeUs < previous.timeUs)) {
      checkedSuccessfully.current = false;
      setResults([]);
    } else if (checkedSuccessfully.current) {
      const currentResults = assess(step, value);
      if (currentResults.some(result => !result.passed)) {
        checkedSuccessfully.current = false;
        setResults(currentResults);
      }
    }
    observation.current = value;
  }, [step, assess, onObserve]);
  const changeSource = useCallback((value: string) => { checkedSuccessfully.current = false; setResults([]); onSourceChange(value); }, [onSourceChange]);
  const startInstructionResize = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = instructionsWidth;
    let finalWidth = startWidth;
    const move = (moveEvent: PointerEvent) => {
      finalWidth = Math.min(720, Math.max(260, startWidth + moveEvent.clientX - startX));
      setInstructionsWidth(finalWidth);
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      try { localStorage.setItem('firmware-academy:instructions-width', String(Math.round(finalWidth))); } catch { /* ignore */ }
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up, { once: true });
  }, [instructionsWidth]);
  const receiveControls = useCallback((value: WorkbenchControls | null) => {
    if (value?.buildFailed && !previousBuildFailed.current) {
      setPane(current => current === 'hardware' ? 'code' : current);
    }
    previousBuildFailed.current = value?.buildFailed ?? false;
    setControls(value);
  }, []);
  const changeCircuit = useCallback((draft: CircuitDraft) => {
    checkedSuccessfully.current = false;
    setResults([]);
    onCircuitChange?.(draft);
  }, [onCircuitChange]);
  const changeAnalogVoltage = useCallback((voltage: number) => { checkedSuccessfully.current = false; setResults([]); setAnalogVoltage(voltage); }, []);
  const changeSerialCommand = useCallback((char: string) => { checkedSuccessfully.current = false; setResults([]); setLastSerialCommand(char); }, []);
  const learning = useMemo<LearningWorkspace>(() => ({ id: stepKey(lesson.id, step.id), source, onSourceChange: changeSource, onObservation: receiveObservation, onControls: receiveControls, hardware: step.hardware, circuit, onCircuitChange: changeCircuit, analogInput: step.analogInput, analogVoltage, onAnalogVoltageChange: changeAnalogVoltage, serialCommands: step.serialCommands, lastSerialCommand, onSerialCommandChange: changeSerialCommand }), [lesson.id, step.id, step.hardware, step.analogInput, step.serialCommands, source, circuit, analogVoltage, lastSerialCommand, changeAnalogVoltage, changeSerialCommand, changeCircuit, changeSource, receiveObservation, receiveControls]);
  const passed = results.length === step.goals.length && results.every(result => result.passed);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    observation.current = null;
    checkedSuccessfully.current = false;
    setResults([]);
    setHints(0);
  }, [variant]);

  function checkWork() {
    const currentResults = assess(step, observation.current);
    checkedSuccessfully.current = currentResults.every(result => result.passed);
    setResults(currentResults);
    if (currentResults.some(result => !result.passed)) {
      const count = (failures.current[variant] ?? 0) + 1;
      failures.current[variant] = count;
      onHintReveal?.(variant, count);
    }
    if (!instructions) setInstructions(true);
    onCheck?.(currentResults);
  }

  function completeExercise() {
    const currentResults = assess(step, observation.current);
    if (currentResults.some(result => !result.passed)) {
      checkedSuccessfully.current = false;
      setResults(currentResults);
      setInstructions(true);
      return;
    }
    onContinue();
  }

  const layouts = { split: 'Split view', code: 'Code focus', hardware: 'Hardware focus' };
  return <>
    <div className="academy-exercise-controls">
      <div className="academy-toolbar-left">
        <button className="text-button" onClick={() => setInstructions(value => !value)} aria-label={instructions ? 'Hide instructions' : 'Show instructions'} aria-expanded={instructions} aria-controls="exercise-instructions"><BookOpen size={16} />Instructions</button>
        {onVariantChange && availableVariants(step).length > 1 && <CompactMenu label={variantLabels[variant]} accessibleLabel="Exercise difficulty" className="academy-layout-menu">{close => <div role="group" aria-label="Difficulty options">{availableVariants(step).map(value => <button key={value} aria-pressed={variant === value} onClick={() => { onVariantChange(value); close(); }}>{variantLabels[value]}{variant === value && <CheckCircle size={15} />}</button>)}</div>}</CompactMenu>}
        <CompactMenu label={layouts[pane]} accessibleLabel="Workspace layout" className="academy-layout-menu">{close => <div role="group" aria-label="Workspace layout options">{(['split', 'code', 'hardware'] as const).map(value => <button key={value} aria-pressed={pane === value} onClick={() => { setPane(value); close(); }}>{layouts[value]}{pane === value && <CheckCircle size={15} />}</button>)}</div>}</CompactMenu>
      </div>
      <div className="academy-toolbar-actions">
        <button className="icon-button" aria-label="Reset simulation" title="Reset simulation" disabled={!controls?.canControl} onClick={() => controls?.reset()}><ArrowCounterClockwise size={17} /></button>
        <button className="icon-button" aria-label={controls?.running ? 'Pause simulation' : 'Resume simulation'} title={controls?.running ? 'Pause simulation' : 'Resume simulation'} disabled={!controls?.canControl} onClick={() => controls?.togglePause()}>{controls?.running ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />}</button>
        <button className={passed ? 'secondary-button' : 'primary-button'} aria-label="Build and run sketch" disabled={!controls?.available || controls.building || controls.loading} onClick={() => controls?.run()}><Play size={14} weight="fill" />{controls?.building ? 'Building…' : controls?.loading ? 'Starting…' : 'Run'}</button>
        <button className="secondary-button academy-check-work" onClick={checkWork} disabled={!!controls?.building || !!controls?.loading}><CheckCircle size={16} />Check work</button>
        {passed && !dailyChallenge && <button className="primary-button academy-complete-action" onClick={completeExercise}>{input.kind === 'project' ? 'Complete capstone' : 'Complete lesson'}<ArrowRight size={16} /></button>}
      </div>
    </div>
    <div id="academy-content" className={`academy-exercise-layout${instructions ? '' : ' instructions-hidden'} exercise-pane-${pane}`} style={{ '--editor-share': `${editorShare}%`, '--instructions-width': `${instructionsWidth}px` } as CSSProperties}>
      <aside id="exercise-instructions" className="academy-exercise-instructions" hidden={!instructions} aria-label="Exercise instructions">
        <button className="text-button academy-back-explanation" onClick={onBack}><ArrowLeft size={14} />{dailyChallenge ? 'Back to Home' : 'Back to explanation'}</button>
        <p className="academy-eyebrow">{eyebrow} · {input.kind === 'project' ? 'CAPSTONE' : 'BUILD'}</p>
        <h1 ref={heading} tabIndex={-1}>{step.title}</h1><p>{step.paragraphs[0]}</p>
        {step.paragraphs.length > 1 && <details className="academy-api-reference"><summary>API reference & guidance</summary>{step.paragraphs.slice(1).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</details>}
        {step.realHardware && <details className="academy-api-reference academy-real-hardware"><summary>Build this on real hardware</summary><p>{step.realHardware.summary}</p><HardwareDiagramView diagram={step.realHardware.diagram} /></details>}
        <h2>What to make happen</h2>
        <ul className="academy-goals">{step.goals.map(goal => {
          const result = results.find(item => item.id === goal.id);
          return <li key={goal.id} className={result?.passed ? 'goal-passed' : result && !result.passed ? 'goal-failed' : ''}><CheckCircle size={19} weight={result ? 'fill' : 'regular'} /><div><strong>{goal.label}</strong>{result && <span>{result.detail}</span>}</div></li>;
        })}</ul>
        <div className={`academy-check-feedback${passed ? ' is-passed' : ''}`} role="status">{results.length > 0 && (passed ? `All goals observed. Complete this ${input.kind === 'project' ? 'capstone' : 'lesson'} when you’re ready.` : 'Not there yet. Adjust your sketch using the feedback above, run it, then check again.')}</div>
        <p className="academy-observation-note">Checks use the current compiled sketch and simulated evidence{step.hardware ? ', plus your actual circuit connections and the stated current model' : ''}, not words in your code.</p>
        {exerciseHints.length > 0 && <div className="academy-hints">
          {dailyChallenge ? <button className="text-button" disabled={hints === exerciseHints.length} onClick={() => setHints(value => value + 1)}><Lightbulb size={17} />{hints === exerciseHints.length ? 'All hints shown' : hints ? 'Show another hint' : 'Need a hint?'}</button> : !hintsRevealed && <p>Hints unlock after {HINT_FAILURE_BUDGET} failed checks for this difficulty.</p>}
          <div role="status">{exerciseHints.slice(0, dailyChallenge ? hints : hintsRevealed ? exerciseHints.length : 0).map((hint, index) => <p key={index}><strong>Hint {index + 1}.</strong> {hint}</p>)}</div>
        </div>}
      </aside>
      {instructions && <button className="academy-instruction-resizer" type="button" aria-label="Resize instructions pane" title="Drag to resize instructions" onPointerDown={startInstructionResize} />}
      <section className="academy-exercise-workspace" aria-label="Code and hardware workspace"><Suspense fallback={<WorkspaceLoading />}><Workbench key={variant} learning={learning} darkMode={dark} paneDivider={<PaneDivider value={editorShare} onChange={setEditorShare} />} /></Suspense></section>
    </div>
  </>;
}
