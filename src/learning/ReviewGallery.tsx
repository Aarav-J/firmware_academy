import { useEffect, useState } from 'react';
import { LessonContent } from './LessonContent';
import { ExerciseView } from './LearningApp';
import { CircuitActivity } from './CircuitActivity';
import { decodeCircuitDraft } from './circuit-model';
import type { CircuitDraft } from './circuit-types';
import { decodeReviews, REVIEW_STORAGE_KEY, reviewSteps } from './review-model';
import type { ReviewRecords, ReviewStatus } from './review-model';
import './review-gallery.css';

const labels = { read: 'Learn', explore: 'Visual', predict: 'Test', circuit: 'Practice', exercise: 'Build', project: 'Capstone' };
function initialReviews() {
  try { return decodeReviews(localStorage.getItem(REVIEW_STORAGE_KEY)); } catch { return {}; }
}
function StepPreview({ item, dark }: { item: typeof reviewSteps[number]; dark: boolean }) {
  const { lesson, step } = item;
  const [answer, setAnswer] = useState<string>();
  const [source, setSource] = useState(step.kind === 'exercise' || step.kind === 'project' ? step.starterCode : '');
  const [circuit, setCircuit] = useState<CircuitDraft | undefined>(step.kind === 'circuit' ? decodeCircuitDraft(step.scenario, null) : undefined);
  if (step.kind === 'exercise' || step.kind === 'project') return <ExerciseView lesson={lesson} step={step} eyebrow="QA sandbox · no progress saved" source={source} dark={dark} onSourceChange={setSource} circuit={circuit} onCircuitChange={setCircuit} onContinue={() => {}} onBack={() => {}} />;
  if (step.kind === 'circuit' && circuit) return <CircuitActivity step={step} draft={circuit} onChange={setCircuit} onComplete={() => {}} />;
  return <LessonContent lesson={lesson} step={step} answer={answer} onAnswer={setAnswer} />;
}

/** Dev-only entry point: LearningApp is never mounted, so auth/progress sync is not initialized. */
export default function ReviewGallery() {
  const requested = decodeURIComponent(location.hash.slice('#/review/'.length));
  const [selected, setSelected] = useState(reviewSteps.find(item => item.key === requested)?.key ?? reviewSteps[0].key);
  const [records, setRecords] = useState<ReviewRecords>(initialReviews);
  const [saveError, setSaveError] = useState('');
  const [query, setQuery] = useState('');
  const [unit, setUnit] = useState('');
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [dark, setDark] = useState(true);
  const [mobile, setMobile] = useState(false);
  const [revision, setRevision] = useState(0);
  const item = reviewSteps.find(entry => entry.key === selected)!;
  const filtered = reviewSteps.filter(entry => (!unit || entry.unit.id === unit) && (!kind || entry.step.kind === kind)
    && (!status || (records[entry.key]?.status ?? 'unreviewed') === status)
    && `${entry.unit.title} ${entry.lesson.title} ${entry.step.title}`.toLowerCase().includes(query.toLowerCase()));
  const position = reviewSteps.findIndex(entry => entry.key === selected);
  const entry = records[selected] ?? { status: 'unreviewed', note: '', updatedAt: '' };
  const reviewed = reviewSteps.filter(step => records[step.key] && records[step.key].status !== 'unreviewed').length;
  useEffect(() => {
    const previous = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    return () => { document.documentElement.dataset.theme = previous; };
  }, [dark]);
  useEffect(() => {
    const change = () => {
      const key = decodeURIComponent(location.hash.slice('#/review/'.length));
      if (reviewSteps.some(step => step.key === key)) setSelected(key);
    };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  function choose(key: string) { setSelected(key); location.hash = `/review/${key}`; }
  function update(patch: Partial<typeof entry>) {
    const next = { ...records, [selected]: { ...entry, ...patch, updatedAt: new Date().toISOString() } };
    setRecords(next);
    try { localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(next)); setSaveError(''); }
    catch { setSaveError('Review could not be saved locally. Export your notes before leaving.'); }
  }
  function exportReport() {
    const report = { exportedAt: new Date().toISOString(), steps: reviewSteps.map(step => ({ key: step.key, unit: step.unit.title, lesson: step.lesson.title, title: step.step.title, kind: step.step.kind, ...records[step.key], status: records[step.key]?.status ?? 'unreviewed' })) };
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'lesson-review.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="review-gallery">
    <header className="review-header">
      <div><h1>Curriculum review</h1><p>{reviewed} / {reviewSteps.length} steps reviewed · Development only · No learning progress or XP saved</p></div>
      <div className="review-actions"><a href="/artifacts/review/desktop-dark/index.html" target="_blank" rel="noreferrer">Screenshot contact sheet</a><button onClick={exportReport}>Export report</button><a href="#/course">Exit review</a></div>
    </header>
    <div className="review-layout">
      <aside className="review-index" aria-label="Curriculum index">
        <label>Find a step<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Lesson or step title" /></label>
        <label>Unit<select value={unit} onChange={event => setUnit(event.target.value)}><option value="">All units</option>{Array.from(new Map(reviewSteps.map(step => [step.unit.id, step.unit])).values()).map(unit => <option key={unit.id} value={unit.id}>{unit.title}</option>)}</select></label>
        <div className="review-filter-pair"><label>Type<select value={kind} onChange={event => setKind(event.target.value)}><option value="">All types</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Status<select value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option><option value="unreviewed">Not reviewed</option><option value="approved">Looks good</option><option value="needs-work">Needs work</option></select></label></div>
        <p className="review-count">{filtered.length} matching steps</p>
        <nav aria-label="Lesson steps">{filtered.map(step => <button key={step.key} onClick={() => choose(step.key)} aria-current={selected === step.key ? 'page' : undefined}>
          <small>{step.unit.title} · {labels[step.step.kind]}</small><strong>{step.lesson.title}</strong><span>{step.step.title}</span><em>{({ approved: 'Looks good', 'needs-work': 'Needs work', unreviewed: 'Not reviewed' })[records[step.key]?.status ?? 'unreviewed']}</em>
        </button>)}</nav>
      </aside>
      <main className="review-main">
        <section className="review-controls" aria-label="Preview controls">
          <div className="review-actions"><button disabled={position === 0} onClick={() => choose(reviewSteps[position - 1].key)}>Previous step</button><span>{position + 1} / {reviewSteps.length}</span><button disabled={position === reviewSteps.length - 1} onClick={() => choose(reviewSteps[position + 1].key)}>Next step</button></div>
          <div className="review-actions"><button aria-pressed={mobile} onClick={() => setMobile(value => !value)}>{mobile ? '390px frame' : 'Full width'}</button><button onClick={() => setDark(value => !value)}>{dark ? 'Switch to light' : 'Switch to dark'}</button><button onClick={() => setRevision(value => value + 1)}>Reset interaction</button></div>
        </section>
        <section className="review-assessment" aria-label="Review this step">
          <label>Review status<select value={entry.status} onChange={event => update({ status: event.target.value as ReviewStatus })}><option value="unreviewed">Not reviewed</option><option value="approved">Looks good</option><option value="needs-work">Needs work</option></select></label>
          <label>Review notes<textarea value={entry.note} onChange={event => update({ note: event.target.value })} placeholder="What needs fixing? Notes save locally." rows={2} /></label>
          {saveError && <p role="alert">{saveError}</p>}
        </section>
        <p className="review-context">{item.unit.title} / {item.lesson.title} / {labels[item.step.kind]}</p>
        <div className={`review-preview${mobile ? ' review-preview-narrow' : ''}`} data-review-step={selected}>
          <StepPreview key={`${selected}/${revision}`} item={item} dark={dark} />
        </div>
        <p className="review-disclaimer">Uses the production step components. Narrow frame checks container layout; use a real mobile viewport for final responsive QA. Build & run needs the local compiler API. Step drafts and answers reset when you leave; review notes stay on this browser.</p>
      </main>
    </div>
  </div>;
}
