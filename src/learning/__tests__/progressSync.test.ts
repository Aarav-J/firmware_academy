import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { arduinoCourse } from '../course';
import { markStreakHit, STREAK_KEY } from '../LearnerHome';
import { getDailyChallenge } from '../daily-challenge';
import { completeDailyChallenge } from '../dailyChallengeSync';
import { notifyLearningStorage } from '../syncStorage';
import { courseLessons, decodeProgress, initialProgress, PROGRESS_STORAGE_KEY } from '../progress';
import { accountProgressKey, initProgressSync, mergeProgress, mergeStreaks, type ProgressSyncController } from '../progressSync';
import { deleteProject, PROJECT_FILES_PREFIX, PROJECT_FILES_TOMBSTONES_PREFIX, PROJECT_LIST_KEY, saveProjectFiles } from '../projects';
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

  it('selects difficulty independently per step using each variant clock', () => {
    const local = progress({ updated_at: newer,
      variantChoices: { shared: 'challenge', remoteNewer: 'guided', localOnly: 'unassisted' },
      syncTimestamps: { location: newer, drafts: {}, predictions: {}, circuits: {}, variantChoices: { shared: newer, remoteNewer: older, localOnly: older } },
    });
    const remote = progress({ updated_at: newer,
      variantChoices: { shared: 'guided', remoteNewer: 'unassisted', remoteOnly: 'challenge' },
      syncTimestamps: { location: newer, drafts: {}, predictions: {}, circuits: {}, variantChoices: { shared: older, remoteNewer: newer, remoteOnly: older } },
    });
    expect(mergeProgress(local, remote).variantChoices).toEqual({ shared: 'challenge', remoteNewer: 'unassisted', localOnly: 'unassisted', remoteOnly: 'challenge' });
    const merged = mergeProgress(progress({ updated_at: older, variantChoices: { [draftKey]: 'guided' } }), progress({ updated_at: newer, variantChoices: { [draftKey]: 'challenge' } }));
    expect(decodeProgress(arduinoCourse, JSON.stringify(merged)).syncTimestamps?.variantChoices?.[draftKey]).toBe(newer);
  });

  it('unions revealed step+variant hints even when the other snapshot is newer', () => {
    const local = progress({ updated_at: older, hintsRevealed: { [`${draftKey}:guided`]: true } });
    const remote = progress({ updated_at: newer, hintsRevealed: { [`${draftKey}:challenge`]: true } });
    const expected = { [`${draftKey}:guided`]: true, [`${draftKey}:challenge`]: true };
    expect(mergeProgress(local, remote).hintsRevealed).toEqual(expected);
    expect(mergeProgress(remote, local).hintsRevealed).toEqual(expected);
    expect(mergeProgress(mergeProgress(local, remote), progress({ updated_at: newer })).hintsRevealed).toEqual(expected);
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
  const write = vi.fn(async (table: string, payload: Record<string, unknown> | Record<string, unknown>[], _signal: AbortSignal) => {
    const keys = table === 'learning_progress' ? ['user_id', 'course_id'] : table === 'project_files' ? ['project_id', 'path'] : table === 'streaks' ? ['user_id'] : ['id'];
    for (const incoming of structuredClone(Array.isArray(payload) ? payload : [payload])) {
      const index = rows[table].findIndex(row => keys.every(key => row[key] === incoming[key]));
      if (index < 0) rows[table].push(incoming);
      else if (Date.parse(String(incoming.updated_at)) > Date.parse(String(rows[table][index].updated_at))) rows[table][index] = incoming;
    }
    return { error: null as unknown };
  });
  const select = vi.fn(async (table: string, _signal: AbortSignal) => ({ data: structuredClone(rows[table]), error: null as unknown }));
  const remove = vi.fn((table: string, matches: (row: Record<string, unknown>) => boolean) => {
    rows[table] = rows[table].filter(row => !matches(row));
  });
  const client = {
    from(table: string) {
      const filters: ((row: Record<string, unknown>) => boolean)[] = [];
      let deleting = false;
      let single = false;
      let signal: AbortSignal;
      let payload: Record<string, unknown> | Record<string, unknown>[] | undefined;
      const execute = async () => {
        if (payload) return write(table, payload, signal);
        const result = await select(table, signal);
        const matches = (row: Record<string, unknown>) => filters.every(filter => filter(row));
        const data = result.data.filter(matches);
        if (deleting) remove(table, matches);
        return { ...result, data: single ? data[0] ?? null : data };
      };
      const query = {
        select() { return query; },
        delete() { deleting = true; return query; },
        eq(key: string, value: unknown) { filters.push(row => row[key] === value); return query; },
        lte(key: string, value: string) { filters.push(row => String(row[key]) <= value); return query; },
        maybeSingle() { single = true; return query; },
        abortSignal(value: AbortSignal) { signal = value; return query; },
        then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) { return execute().then(resolve, reject); },
        upsert(value: Record<string, unknown> | Record<string, unknown>[]) { payload = value; return query; },
      };
      return query;
    },
  } as unknown as SupabaseClient;
  return { rows, write, select, remove, client };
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
  it('stamps variant-only and hint-only writes without touching legacy guest progress', async () => {
    const db = database();
    const guest = JSON.stringify(progress());
    localStorage.setItem(PROGRESS_STORAGE_KEY, guest);
    const sync = start(db);
    sync.onSignIn({ id: 'learner' });
    await settled();
    sync.push({ ...local, variantChoices: { [draftKey]: 'challenge' } });
    await vi.advanceTimersByTimeAsync(1000);
    const selected = db.rows.learning_progress[0].payload as LearningProgress;
    expect(selected.variantChoices[draftKey]).toBe('challenge');
    expect(selected.syncTimestamps?.variantChoices?.[draftKey]).toBeTruthy();
    const choiceClock = selected.syncTimestamps?.variantChoices?.[draftKey];
    sync.push({ ...local, hintsRevealed: { [`${draftKey}:challenge`]: true } });
    await vi.advanceTimersByTimeAsync(1000);
    const revealed = db.rows.learning_progress[0].payload as LearningProgress;
    expect(revealed.hintsRevealed[`${draftKey}:challenge`]).toBe(true);
    expect(revealed.syncTimestamps?.variantChoices?.[draftKey]).toBe(choiceClock);
    expect(Date.parse(revealed.updated_at!)).toBeGreaterThan(Date.parse(selected.updated_at!));
    expect(localStorage.getItem(PROGRESS_STORAGE_KEY)).toBe(guest);
  });

  it('never modifies the legacy guest key while signing in, pushing, or switching accounts', async () => {
    const db = database();
    const guest = JSON.stringify(progress({ completedSteps: [completionA] }));
    localStorage.setItem(PROGRESS_STORAGE_KEY, guest);
    local = decodeProgress(arduinoCourse, guest);
    const sync = start(db);
    sync.onSignIn({ id: 'learner' });
    await settled();
    sync.push({ ...local, drafts: { [draftKey]: 'account-only source' } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(JSON.parse(localStorage.getItem(accountProgressKey('learner'))!).drafts[draftKey]).toBe('account-only source');
    expect((db.rows.learning_progress[0].payload as LearningProgress).drafts[draftKey]).toBe('account-only source');
    expect(localStorage.getItem(PROGRESS_STORAGE_KEY)).toBe(guest);
    // The original controller archived the legacy key inside account snapshots.
    // Upgrading must not restore that archived value over the migration source.
    localStorage.setItem('firmware-academy:sync:account:other-account', JSON.stringify({
      [PROGRESS_STORAGE_KEY]: JSON.stringify(progress({ completedSteps: [completionB] })),
    }));
    sync.onSignIn({ id: 'other-account' });
    await settled();
    sync.onSignIn({ id: 'learner' });
    await settled();
    expect(localStorage.getItem(PROGRESS_STORAGE_KEY)).toBe(guest);
    expect(local.drafts[draftKey]).toBe('account-only source');
  });

  it('reconciles on sign-in, persists the merge, then debounces the latest draft', async () => {
    const db = database();
    local = progress({ updated_at: older, completedSteps: [completionA], drafts: { [draftKey]: 'local' } });
    db.rows.learning_progress = [{ user_id: 'learner', course_id: arduinoCourse.id, updated_at: newer, payload: progress({ updated_at: newer, completedSteps: [completionB], drafts: { [draftKey]: 'remote' } }) }];
    const sync = start(db);
    sync.onSignIn({ id: 'learner' });
    await settled();
    expect(local.completedSteps).toEqual([completionA, completionB]);
    expect(local.drafts[draftKey]).toBe('remote');
    expect(JSON.parse(localStorage.getItem(accountProgressKey('learner'))!)).toEqual(local);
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
    // LearningApp initially reads the guest key on reload, not the account cache.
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
    await settled();
    const before = local;
    sync.dispose();
    finish({ data: [], error: null });
    await vi.advanceTimersByTimeAsync(2000);
    expect(db.write).not.toHaveBeenCalled();
    expect(local).toBe(before);
  });

  it('aborts an in-flight upsert on dispose and ignores even a late successful resolution', async () => {
    const db = database();
    let finish!: (value: { error: null }) => void;
    let signal!: AbortSignal;
    db.write.mockImplementationOnce((_table, _payload, requestSignal) => {
      signal = requestSignal;
      return new Promise(resolve => { finish = resolve; });
    });
    const setLocal = vi.fn((value: LearningProgress) => { local = value; });
    const onSynced = vi.fn();
    controller = initProgressSync({ supabase: db.client, getLocal: () => local, setLocal, onError: errors, onSynced });
    controller.onSignIn({ id: 'learner' });
    await settled();
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal.aborted).toBe(false);
    const before = local;
    const cached = localStorage.getItem(accountProgressKey('learner'));
    setLocal.mockClear();
    db.select.mockClear();
    controller.dispose();
    expect(signal.aborted).toBe(true);
    // Simulate a transport that resolves despite cancellation: generation guards
    // still prevent readback, callbacks, cache writes, or React state updates.
    finish({ error: null });
    await vi.advanceTimersByTimeAsync(2000);
    expect(local).toBe(before);
    expect(localStorage.getItem(accountProgressKey('learner'))).toBe(cached);
    expect(setLocal).not.toHaveBeenCalled();
    expect(onSynced).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    expect(db.select).not.toHaveBeenCalled();
    expect(db.write).toHaveBeenCalledTimes(1);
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

  it('detaches streak state on sign-out and never uploads guest completion on same-account return', async () => {
    const db = database();
    const streak = { lastActiveDay: '2026-01-04', count: 4, weekly: ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04'] };
    localStorage.setItem(STREAK_KEY, JSON.stringify(streak));
    const sync = start(db);
    sync.onSignIn({ id: 'learner' });
    await settled();
    const remote = structuredClone(db.rows.streaks);
    const accountProgress = localStorage.getItem(accountProgressKey('learner'));
    sync.onSignIn(null);
    expect(localStorage.getItem(STREAK_KEY)).toBeNull();
    expect(localStorage.getItem(STREAK_KEY + ':updated_at')).toBeNull();
    db.write.mockClear();
    await completeDailyChallenge(getDailyChallenge());
    await settled();
    expect(localStorage.getItem(STREAK_KEY)).toBeNull();
    expect(localStorage.getItem(accountProgressKey('learner'))).toBe(accountProgress);
    expect(db.write).not.toHaveBeenCalled();
    // Also defend against another guest feature writing the shared keys.
    markStreakHit();
    sync.dispose();
    start(db).onSignIn({ id: 'learner' });
    await settled();
    expect(JSON.parse(localStorage.getItem(STREAK_KEY)!)).toEqual(streak);
    expect(db.rows.streaks).toEqual(remote);
    expect(db.write.mock.calls.filter(([table]) => table === 'streaks')).toEqual([
      ['streaks', expect.objectContaining({ user_id: 'learner', last_active_day: '2026-01-04', count: 4 }), expect.any(AbortSignal)],
    ]);
  });

  it('restores a signed-out account streak after another account uses the working set', async () => {
    const db = database();
    const streak = { lastActiveDay: '2026-01-04', count: 4, weekly: ['2026-01-04'] };
    localStorage.setItem(STREAK_KEY, JSON.stringify(streak));
    const sync = start(db);
    sync.onSignIn({ id: 'account-a' });
    await settled();
    sync.onSignIn(null);
    await completeDailyChallenge(getDailyChallenge());
    sync.onSignIn({ id: 'account-b' });
    await settled();
    expect(db.rows.streaks.find(row => row.user_id === 'account-b')!.count).toBe(0);
    sync.onSignIn({ id: 'account-a' });
    await settled();
    expect(JSON.parse(localStorage.getItem(STREAK_KEY)!)).toEqual(streak);
    expect(db.rows.streaks.find(row => row.user_id === 'account-a')!.count).toBe(4);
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

  it('deletes synced custom sources on template reset instead of resurrecting them', async () => {
    const db = database();
    localStorage.setItem(PROJECT_LIST_KEY, JSON.stringify([{ id: 'project', name: 'Custom', profileId: 'arduino-uno', createdAt: Date.parse(older), updatedAt: Date.parse(older) }]));
    saveProjectFiles('project', { 'custom.cpp': 'custom source' });
    start(db).onSignIn({ id: 'learner' });
    await settled();
    expect(db.rows.project_files).toEqual([expect.objectContaining({ path: 'custom.cpp', contents: 'custom source' })]);
    saveProjectFiles('project', {});
    await settled();
    expect(db.remove).toHaveBeenCalledWith('project_files', expect.any(Function));
    expect(db.rows.project_files).toEqual([]);
    expect(JSON.parse(localStorage.getItem(PROJECT_FILES_PREFIX + 'project')!)).toEqual({});
    expect(JSON.parse(localStorage.getItem(PROJECT_FILES_TOMBSTONES_PREFIX + 'project')!)).toEqual([]);
    // A subsequent fetch must not bounce the reset back to the old source.
    controller!.syncProjectFiles('project');
    await settled();
    expect(db.rows.project_files).toEqual([]);
    expect(JSON.parse(localStorage.getItem(PROJECT_FILES_PREFIX + 'project')!)).toEqual({});
  });

  it('keeps file deletion intent across offline reloads and retries failed deletes', async () => {
    const db = database();
    localStorage.setItem(PROJECT_LIST_KEY, JSON.stringify([{ id: 'project', name: 'Custom', profileId: 'arduino-uno', createdAt: Date.parse(older), updatedAt: Date.parse(older) }]));
    saveProjectFiles('project', { 'custom.cpp': 'custom source' });
    start(db).onSignIn({ id: 'learner' });
    await settled();
    online = false;
    saveProjectFiles('project', {});
    controller!.dispose();
    expect(JSON.parse(localStorage.getItem(PROJECT_FILES_TOMBSTONES_PREFIX + 'project')!)).toEqual([
      expect.objectContaining({ path: 'custom.cpp', deleted_at: expect.any(String) }),
    ]);
    start(db).onSignIn({ id: 'learner' });
    online = true;
    db.remove.mockImplementationOnce(() => { throw new Error('delete failed'); });
    browser.dispatchEvent(new Event('online'));
    await settled();
    expect(errors).toHaveBeenCalledWith(expect.objectContaining({ message: 'delete failed' }));
    expect(JSON.parse(localStorage.getItem(PROJECT_FILES_PREFIX + 'project')!)).toEqual({});
    expect(JSON.parse(localStorage.getItem(PROJECT_FILES_TOMBSTONES_PREFIX + 'project')!)).toHaveLength(1);
    browser.dispatchEvent(new Event('online'));
    await settled();
    expect(db.rows.project_files).toEqual([]);
    expect(JSON.parse(localStorage.getItem(PROJECT_FILES_TOMBSTONES_PREFIX + 'project')!)).toEqual([]);
  });

  it('preserves a newer remote edit instead of deleting it with an older tombstone', async () => {
    const db = database();
    localStorage.setItem(PROJECT_LIST_KEY, JSON.stringify([{ id: 'project', name: 'Custom', profileId: 'arduino-uno', createdAt: Date.parse(older), updatedAt: Date.parse(older) }]));
    saveProjectFiles('project', { 'custom.cpp': 'local source' });
    saveProjectFiles('project', {});
    db.rows.project_files = [{ project_id: 'project', path: 'custom.cpp', contents: 'newer remote source', updated_at: '2026-01-06T00:00:00.000Z' }];
    start(db).onSignIn({ id: 'learner' });
    await settled();
    expect(db.remove).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(PROJECT_FILES_PREFIX + 'project')!)).toEqual({ 'custom.cpp': 'newer remote source' });
    expect(JSON.parse(localStorage.getItem(PROJECT_FILES_TOMBSTONES_PREFIX + 'project')!)).toEqual([]);
  });

  it('does not resurrect a source reset while its upload was in flight', async () => {
    const db = database();
    localStorage.setItem(PROJECT_LIST_KEY, JSON.stringify([{ id: 'project', name: 'Custom', profileId: 'arduino-uno', createdAt: Date.parse(older), updatedAt: Date.parse(older) }]));
    saveProjectFiles('project', { 'custom.cpp': 'custom source' });
    const write = db.write.getMockImplementation()!;
    let finish!: () => void;
    db.write.mockImplementation((table, payload, signal) => table === 'project_files'
      ? new Promise(resolve => { finish = () => { void write(table, payload, signal).then(resolve); }; })
      : write(table, payload, signal));
    start(db).onSignIn({ id: 'learner' });
    await settled();
    expect(finish).toBeTypeOf('function');
    saveProjectFiles('project', {});
    finish();
    await settled();
    expect(db.rows.project_files).toEqual([]);
    expect(JSON.parse(localStorage.getItem(PROJECT_FILES_PREFIX + 'project')!)).toEqual({});
    expect(JSON.parse(localStorage.getItem(PROJECT_FILES_TOMBSTONES_PREFIX + 'project')!)).toEqual([]);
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
