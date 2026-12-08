import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { arduinoCourse } from '../course';
import { STREAK_KEY } from '../LearnerHome';
import { notifyLearningStorage } from '../syncStorage';
import { courseLessons, decodeProgress, initialProgress, PROGRESS_STORAGE_KEY } from '../progress';
import { initProgressSync, mergeProgress, mergeStreaks, type ProgressSyncController } from '../progressSync';
import { deleteProject, PROJECT_FILES_PREFIX, PROJECT_LIST_KEY, saveProjectFiles } from '../projects';
import type { LearningProgress } from '../types';
import { stepKey } from '../types';

const older = '2026-01-01T10:00:00.000Z';
const newer = '2026-01-02T10:00:00.000Z';
const lessons = courseLessons(arduinoCourse);
const exerciseLesson = lessons.find(lesson => lesson.steps.some(step => step.kind === 'exercise'))!;
const draftKey = stepKey(exerciseLesson.id, exerciseLesson.steps.find(step => step.kind === 'exercise')!.id);
const completionA = stepKey(lessons[0].id, lessons[0].steps[0].id);
const completionB = stepKey(lessons[0].id, lessons[0].steps[1].id);
const progress = (overrides: Partial<LearningProgress> = {}): LearningProgress => ({ ...initialProgress(arduinoCourse), ...overrides });

describe('mergeProgress', () => {
  it('unions completed steps and selects each draft by its own last-writer clock', () => {
    const local = progress({
      updated_at: newer, completedSteps: [completionA], drafts: { shared: 'local', localOnly: 'keep', remoteNewer: 'old' },
      syncTimestamps: { location: newer, drafts: { shared: newer, localOnly: older, remoteNewer: older }, predictions: {}, circuits: {} },
    });
    const remote = progress({
      updated_at: newer, completedSteps: [completionA, completionB], drafts: { shared: 'remote old', remoteOnly: 'keep too', remoteNewer: 'new' },
      syncTimestamps: { location: older, drafts: { shared: older, remoteOnly: newer, remoteNewer: newer }, predictions: {}, circuits: {} },
    });
    const merged = mergeProgress(local, remote);
    expect(merged.completedSteps).toEqual([completionA, completionB]);
    expect(merged.drafts).toEqual({ shared: 'local', localOnly: 'keep', remoteOnly: 'keep too', remoteNewer: 'new' });
    expect(local.drafts.shared).toBe('local');
    expect(remote.drafts.shared).toBe('remote old');
  });

  it('supports legacy row clocks, location, predictions and circuit drafts', () => {
    const local = progress({ updated_at: older, predictions: { guess: 'old' } });
    const remote = progress({ updated_at: newer, lessonId: 'remote-lesson', stepId: 'remote-step', predictions: { guess: 'new' }, circuits: { circuit: { layout: { components: [], wires: [] }, currentAnswer: '10' } } });
    const merged = mergeProgress(local, remote);
    expect(merged.lessonId).toBe('remote-lesson');
    expect(merged.stepId).toBe('remote-step');
    expect(merged.predictions.guess).toBe('new');
    expect(merged.circuits).toEqual(remote.circuits);
  });

  it('preserves per-key clocks across the local progress decoder', () => {
    const value = mergeProgress(progress({ updated_at: older, drafts: { [draftKey]: 'old' } }), progress({ updated_at: newer, drafts: { [draftKey]: 'new' } }));
    const restored = decodeProgress(arduinoCourse, JSON.stringify(value));
    expect(restored.syncTimestamps?.drafts[draftKey]).toBe(newer);
  });
});

it('merges streak days without doubling same-day activity', () => {
  expect(mergeStreaks(
    { lastActiveDay: '2026-01-02', count: 2, weekly: ['2026-01-01', '2026-01-02'] },
    { lastActiveDay: '2026-01-03', count: 1, weekly: ['2026-01-03'] },
  )).toEqual({ lastActiveDay: '2026-01-03', count: 3, weekly: ['2026-01-01', '2026-01-02', '2026-01-03'] });
});

/** Small thenable PostgREST fake; tests exercise scheduling, not Supabase internals. */
function database() {
  const rows: Record<string, Record<string, unknown>[]> = { learning_progress: [], projects: [], project_files: [], streaks: [] };
  const write = vi.fn(async (table: string, payload: Record<string, unknown> | Record<string, unknown>[]) => {
    const keys = table === 'learning_progress' ? ['user_id', 'course_id'] : table === 'project_files' ? ['project_id', 'path'] : table === 'streaks' ? ['user_id'] : ['id'];
    for (const incoming of structuredClone(Array.isArray(payload) ? payload : [payload])) {
      const index = rows[table].findIndex(row => keys.every(key => row[key] === incoming[key]));
      if (index < 0) rows[table].push(incoming);
      else if (Date.parse(String(incoming.updated_at)) > Date.parse(String(rows[table][index].updated_at))) rows[table][index] = incoming;
    }
    return { error: null as unknown };
  });
  const select = vi.fn(async (table: string) => ({ data: structuredClone(rows[table]), error: null as unknown }));
  const client = {
    from(table: string) {
      const filters: [string, unknown][] = [];
      let deleting = false;
      const selected = async (single = false) => {
        const result = await select(table);
        const matches = (row: Record<string, unknown>) => filters.every(([key, value]) => row[key] === value);
        const data = result.data.filter(matches);
        if (deleting) rows[table] = rows[table].filter(row => !matches(row));
        return { ...result, data: single ? data[0] ?? null : data };
      };
      const query = {
        select() { return query; },
        delete() { deleting = true; return query; },
        eq(key: string, value: unknown) { filters.push([key, value]); return query; },
        maybeSingle: () => selected(true),
        then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) { return selected().then(resolve, reject); },
        upsert(payload: Record<string, unknown> | Record<string, unknown>[]) { return write(table, payload); },
      };
      return query;
    },
  } as unknown as SupabaseClient;
  return { rows, write, select, client };
}

let controller: ProgressSyncController | undefined;
let browser: EventTarget;
let local: LearningProgress;
let online: boolean;
const errors = vi.fn();
const settled = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-05T12:00:00Z'));
  browser = new EventTarget();
  const storage = new Map<string, string>();
  vi.stubGlobal('window', browser);
  online = true;
  vi.stubGlobal('navigator', { get onLine() { return online; } });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
  });
  local = progress();
  errors.mockClear();
});
afterEach(() => { controller?.dispose(); controller = undefined; vi.useRealTimers(); vi.unstubAllGlobals(); });

function start(db: ReturnType<typeof database>) {
  controller = initProgressSync({ supabase: db.client, getLocal: () => local, setLocal: value => { local = value; }, onError: errors });
  return controller;
}

describe('sync controller', () => {
  it('reconciles on sign-in, persists the merge, then debounces the latest draft', async () => {
    const db = database();
    local = progress({ updated_at: older, completedSteps: [completionA], drafts: { [draftKey]: 'local' } });
    db.rows.learning_progress = [{ user_id: 'learner', course_id: arduinoCourse.id, updated_at: newer, payload: progress({ updated_at: newer, completedSteps: [completionB], drafts: { [draftKey]: 'remote' } }) }];
    const sync = start(db);
    sync.onSignIn({ id: 'learner' });
    await settled();
    expect(local.completedSteps).toEqual([completionA, completionB]);
    expect(local.drafts[draftKey]).toBe('remote');
    expect(JSON.parse(localStorage.getItem(PROGRESS_STORAGE_KEY)!)).toEqual(local);
    db.write.mockClear();
    sync.push({ ...local, drafts: { [draftKey]: 'first' } });
    sync.push({ ...local, drafts: { [draftKey]: 'latest' } });
    await vi.advanceTimersByTimeAsync(999);
    expect(db.write).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(db.write.mock.calls.filter(([table]) => table === 'learning_progress')).toHaveLength(1);
    expect((db.rows.learning_progress[0].payload as LearningProgress).drafts[draftKey]).toBe('latest');
  });

  it('queues offline edits, including across reload, and flushes on online', async () => {
    const db = database();
    const sync = start(db);
    online = false;
    sync.onSignIn({ id: 'learner' });
    sync.push(progress({ drafts: { [draftKey]: 'offline edit' } }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(db.write).not.toHaveBeenCalled();
    sync.dispose();
    local = decodeProgress(arduinoCourse, localStorage.getItem(PROGRESS_STORAGE_KEY));
    start(db).onSignIn({ id: 'learner' });
    online = true;
    browser.dispatchEvent(new Event('online'));
    await settled();
    expect((db.rows.learning_progress[0].payload as LearningProgress).drafts[draftKey]).toBe('offline edit');
  });

  it('reports failures without throwing and retries without dropping a newer edit', async () => {
    const db = database();
    db.write.mockResolvedValueOnce({ error: new Error('offline') });
    const sync = start(db);
    sync.onSignIn({ id: 'learner' });
    await settled();
    expect(errors).toHaveBeenCalledWith(expect.objectContaining({ message: 'offline' }));
    sync.push({ ...local, drafts: { [draftKey]: 'newer while failed' } });
    browser.dispatchEvent(new Event('online'));
    await settled();
    expect((db.rows.learning_progress[0].payload as LearningProgress).drafts[draftKey]).toBe('newer while failed');
  });

  it('cancels pending writes on dispose and ignores a stale sign-in response', async () => {
    const db = database();
    let finish!: (value: { data: Record<string, unknown>[]; error: null }) => void;
    db.select.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const sync = start(db);
    sync.onSignIn({ id: 'learner' });
    sync.push(progress({ drafts: { [draftKey]: 'pending' } }));
    const before = local;
    sync.dispose();
    finish({ data: [], error: null });
    await vi.advanceTimersByTimeAsync(2000);
    expect(db.write).not.toHaveBeenCalled();
    expect(local).toBe(before);
  });

  it('merges streaks on sign-in and syncs later activity with its mutation clock', async () => {
    const db = database();
    localStorage.setItem(STREAK_KEY, JSON.stringify({ lastActiveDay: '2026-01-03', count: 1, weekly: ['2026-01-03'] }));
    db.rows.streaks = [{ user_id: 'learner', last_active_day: '2026-01-02', count: 2, weekly: ['2026-01-01', '2026-01-02'], updated_at: older }];
    start(db).onSignIn({ id: 'learner' });
    await settled();
    expect(db.rows.streaks[0].count).toBe(3);
    localStorage.setItem(STREAK_KEY, JSON.stringify({ lastActiveDay: '2026-01-04', count: 4, weekly: ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'] }));
    localStorage.setItem(STREAK_KEY + ':updated_at', JSON.stringify('2026-01-05T12:00:00.001Z'));
    notifyLearningStorage(STREAK_KEY);
    await settled();
    expect(db.rows.streaks[0].count).toBe(4);
    expect(db.rows.streaks[0].last_active_day).toBe('2026-01-04');
  });

  it('isolates account caches instead of importing one user’s drafts into another user', async () => {
    const db = database();
    local = progress({ drafts: { [draftKey]: 'private A draft' } });
    const sync = start(db);
    sync.onSignIn({ id: 'account-a' });
    await settled();
    sync.onSignIn(null);
    sync.onSignIn({ id: 'account-b' });
    await settled();
    expect((db.rows.learning_progress.find(row => row.user_id === 'account-b')!.payload as LearningProgress).drafts).toEqual({});
    sync.onSignIn({ id: 'account-a' });
    await settled();
    expect(local.drafts[draftKey]).toBe('private A draft');
  });

  it('reads the accepted row back and reconciles a racing cloud writer', async () => {
    const db = database();
    local = progress({ updated_at: older, completedSteps: [completionA], drafts: { [draftKey]: 'local' } });
    db.write.mockImplementationOnce(async () => {
      db.rows.learning_progress = [{ user_id: 'learner', course_id: arduinoCourse.id, updated_at: newer,
        payload: progress({ updated_at: newer, completedSteps: [completionB], drafts: { [draftKey]: 'racing writer' } }),
      }];
      return { error: null };
    });
    start(db).onSignIn({ id: 'learner' });
    await settled();
    expect(local.drafts[draftKey]).toBe('racing writer');
    expect(local.completedSteps).toEqual(expect.arrayContaining([completionA, completionB]));
    expect((db.rows.learning_progress[0].payload as LearningProgress).completedSteps).toEqual(expect.arrayContaining([completionA, completionB]));
  });

  it('syncs project metadata and files using the existing plain path-to-source shape', async () => {
    const db = database();
    localStorage.setItem(PROJECT_LIST_KEY, JSON.stringify([{ id: 'project', name: 'Blink', profileId: 'arduino-uno', createdAt: Date.parse(older), updatedAt: Date.parse(older) }]));
    localStorage.setItem(PROJECT_FILES_PREFIX + 'project', JSON.stringify({ 'sketch.ino': 'old' }));
    db.rows.project_files = [{ project_id: 'project', path: 'sketch.ino', contents: 'remote', updated_at: newer }];
    const sync = start(db);
    sync.onSignIn({ id: 'learner' });
    await settled();
    expect(JSON.parse(localStorage.getItem(PROJECT_FILES_PREFIX + 'project')!)).toEqual({ 'sketch.ino': 'remote' });
    saveProjectFiles('project', { 'sketch.ino': 'edited here' });
    await settled();
    expect(db.rows.project_files[0].contents).toBe('edited here');
    expect(db.rows.projects[0].profile_id).toBe('arduino-uno');
    // A deletion made offline is not resurrected when the cloud list is fetched.
    online = false;
    deleteProject('project');
    online = true;
    browser.dispatchEvent(new Event('online'));
    await settled();
    expect(db.rows.projects).toEqual([]);
    expect(db.rows.project_files).toEqual([]);
    expect(JSON.parse(localStorage.getItem(PROJECT_LIST_KEY)!)).toEqual([]);
  });
});
