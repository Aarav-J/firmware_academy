import type { SupabaseClient } from '@supabase/supabase-js';
import { arduinoCourse } from './course';
import { decodeProgress, initialProgress } from './progress';
import { STREAK_KEY, type StreakState } from './LearnerHome';
import { PROJECT_DELETIONS_KEY, PROJECT_FILES_PREFIX, PROJECT_FILES_TOMBSTONES_PREFIX, PROJECT_LIST_KEY, type ProjectFileTombstone, type SavedProject } from './projects';
import { notifyLearningStorage, subscribeLearningStorage } from './syncStorage';
import type { LearningProgress, ProgressTimestamps } from './types';

const EPOCH = '1970-01-01T00:00:00.000Z';
const OWNER_KEY = 'firmware-academy:sync:owner';
const ACCOUNT_PREFIX = 'firmware-academy:sync:account:';
const signedOutStreakKey = (id: string) => `${ACCOUNT_PREFIX}${id}:signed-out-streak`;
const streakKeys = [STREAK_KEY, STREAK_KEY + ':updated_at'];
export const accountProgressKey = (id: string) => `firmware-academy:learning:arduino:account:${id}:v1`;
const groups = ['drafts', 'predictions', 'circuits', 'variantChoices'] as const;
const time = (value?: string) => Number.isFinite(Date.parse(value ?? '')) ? Date.parse(value!) : 0;
const asError = (error: unknown) => error instanceof Error ? error : new Error(typeof error === 'object' && error && 'message' in error ? String(error.message) : String(error));
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = Object.keys(a);
  return left.length === Object.keys(b).length && left.every(key => Object.hasOwn(b, key) && same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}
const sameProgress = (a: LearningProgress, b: LearningProgress) => same(
  { ...a, completedSteps: [...a.completedSteps].sort() },
  { ...b, completedSteps: [...b.completedSteps].sort() },
);
// Creating a merged snapshot is a NEW mutation, not a retry timestamp refresh.
const nextTime = (...values: (string | undefined)[]) => new Date(Math.max(Date.now(), ...values.map(value => time(value) + 1))).toISOString();

type MergeClocks = ProgressTimestamps & { variantChoices: Record<string, string> };

function timestamps(progress: LearningProgress): MergeClocks {
  const fallback = progress.updated_at ?? EPOCH;
  return {
    location: progress.syncTimestamps?.location ?? fallback,
    drafts: Object.fromEntries(Object.keys(progress.drafts).map(key => [key, progress.syncTimestamps?.drafts[key] ?? fallback])),
    predictions: Object.fromEntries(Object.keys(progress.predictions).map(key => [key, progress.syncTimestamps?.predictions[key] ?? fallback])),
    circuits: Object.fromEntries(Object.keys(progress.circuits ?? {}).map(key => [key, progress.syncTimestamps?.circuits[key] ?? fallback])),
    variantChoices: Object.fromEntries(Object.keys(progress.variantChoices ?? {}).map(key => [key, progress.syncTimestamps?.variantChoices?.[key] ?? fallback])),
  };
}

/**
 * Completion and step+variant hint reveals use monotonic set-union (no un-reveal).
 * Location and drafts/predictions/circuits/variantChoices use last-writer-wins;
 * editable groups have independent per-key clocks inside the existing JSONB payload.
 */
export function mergeProgress(local: LearningProgress, remote: LearningProgress): LearningProgress {
  const left = timestamps(local);
  const right = timestamps(remote);
  const clocks: MergeClocks = { location: left.location, drafts: {}, predictions: {}, circuits: {}, variantChoices: {} };
  const location = time(right.location) >= time(left.location) ? remote : local;
  clocks.location = location === remote ? right.location : left.location;
  const merged: LearningProgress = {
    ...location,
    updated_at: time(remote.updated_at) > time(local.updated_at) ? remote.updated_at : local.updated_at,
    completedSteps: [...new Set([...local.completedSteps, ...remote.completedSteps])],
    drafts: {}, predictions: {}, circuits: {}, variantChoices: {},
    hintsRevealed: { ...local.hintsRevealed, ...remote.hintsRevealed }, syncTimestamps: clocks,
  };
  for (const group of groups) {
    const a = local[group] ?? {};
    const b = remote[group] ?? {};
    const values: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const useRemote = !(key in a) || (key in b && time(right[group][key]) >= time(left[group][key]));
      values[key] = useRemote ? b[key] : a[key];
      clocks[group][key] = (useRemote ? right : left)[group][key];
    }
    Object.assign(merged[group]!, values);
  }
  return merged;
}

/** Only changed fields get a fresh clock, not every draft on every keystroke. */
function stampProgress(next: LearningProgress, previous: LearningProgress): LearningProgress {
  const clocks = timestamps(previous);
  let changed = !same(next.completedSteps, previous.completedSteps) || !same(next.hintsRevealed, previous.hintsRevealed);
  const now = nextTime(previous.updated_at);
  if (next.lessonId !== previous.lessonId || next.stepId !== previous.stepId) {
    clocks.location = now;
    changed = true;
  }
  for (const group of groups) {
    for (const [key, value] of Object.entries(next[group] ?? {})) {
      if (!same(value, previous[group]?.[key])) { clocks[group][key] = now; changed = true; }
    }
  }
  return { ...next, updated_at: changed ? now : previous.updated_at ?? EPOCH, syncTimestamps: clocks };
}

export function mergeStreaks(local: StreakState, remote: StreakState): StreakState {
  const latest = remote.lastActiveDay > local.lastActiveDay ? remote : local;
  const weekly = [...new Set([...local.weekly, ...remote.weekly])].sort();
  // The union can bridge days learned on different devices. Preserve longer histories
  // than the seven-day window, without adding two counts for the same day.
  let consecutive = latest.lastActiveDay ? 1 : 0;
  let day = latest.lastActiveDay;
  while (day) {
    const previous = new Date(day + 'T00:00:00Z');
    previous.setUTCDate(previous.getUTCDate() - 1);
    day = previous.toISOString().slice(0, 10);
    if (!weekly.includes(day)) break;
    consecutive++;
  }
  return {
    lastActiveDay: latest.lastActiveDay,
    count: Math.max(consecutive, local.lastActiveDay === remote.lastActiveDay ? Math.max(local.count, remote.count) : latest.count),
    weekly: weekly.slice(-7),
  };
}

type Options = {
  supabase: SupabaseClient;
  getLocal: () => LearningProgress;
  setLocal: (progress: LearningProgress) => void;
  onError?: (error: Error) => void;
  onSynced?: () => void;
};
export type ProgressSyncController = {
  onSignIn: (user: { id: string } | null) => void;
  push: (progress: LearningProgress) => void;
  syncProjects: () => void;
  syncProjectFiles: (projectId: string) => void;
  syncStreak: () => void;
  dispose: () => void;
};

type ProjectRow = { id: string; name: string; profile_id: SavedProject['profileId']; created_at: string; updated_at: string };
type FileRow = { path: string; contents: string; updated_at: string };
type StreakRow = { last_active_day: string | null; count: number; weekly: string[]; updated_at: string };

/** All APIs are fire-and-forget. Local storage remains the durable offline outbox.
 * A single serialized worker prevents older writes overtaking newer ones. Failed
 * jobs remain queued and retry on online/focus or a bounded exponential backoff.
 */
export function initProgressSync({ supabase, getLocal, setLocal, onError, onSynced }: Options): ProgressSyncController {
  let current: LearningProgress = initialProgress(arduinoCourse);
  try { current = getLocal(); } catch (error) { onError?.(asError(error)); }
  let userId: string | null = null;
  let generation = 0;
  let disposed = false;
  let running = false;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let attempts = 0;
  const pending = new Set<string>();
  const activeRequests = new Set<AbortController>();
  async function request<T>(build: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
    const controller = new AbortController();
    activeRequests.add(controller);
    try { return await build(controller.signal); }
    finally { activeRequests.delete(controller); }
  }
  function abortRequests() {
    for (const controller of activeRequests) controller.abort();
    activeRequests.clear();
  }
  const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;
  const report = (error: unknown) => {
    if (!disposed) onError?.(asError(error));
  };
  const read = <T,>(key: string, fallback: T): T => {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  };
  const write = (key: string, value: unknown) => {
    if (same(read(key, null), value)) return;
    localStorage.setItem(key, JSON.stringify(value));
    notifyLearningStorage(key, true);
  };
  const valid = (version: number) => !disposed && generation === version && userId !== null;
  const check = (error: unknown) => { if (error) throw error; };

  function activateAccount(id: string) {
    const owner = localStorage.getItem(OWNER_KEY);
    if (owner && owner !== id) {
      // Anonymous work is imported on first login only. Never upload a previous
      // account's projects/drafts into a different account on a shared browser.
      const keys = [PROJECT_LIST_KEY, PROJECT_DELETIONS_KEY, STREAK_KEY, STREAK_KEY + ':updated_at'];
      for (const project of read<SavedProject[]>(PROJECT_LIST_KEY, [])) {
        keys.push(PROJECT_FILES_PREFIX + project.id, PROJECT_FILES_PREFIX + project.id + ':timestamps', PROJECT_FILES_TOMBSTONES_PREFIX + project.id);
      }
      const snapshot = Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)]));
      localStorage.setItem(ACCOUNT_PREFIX + owner, JSON.stringify(snapshot));
      const restored = read<Record<string, string | null>>(ACCOUNT_PREFIX + id, {});
      // Older snapshots included the guest progress key. Restore only the
      // project/streak working set, never arbitrary archived storage keys.
      const restoredKeys = Object.keys(restored).filter(key => keys.includes(key)
        || key.startsWith(PROJECT_FILES_PREFIX) || key.startsWith(PROJECT_FILES_TOMBSTONES_PREFIX));
      for (const key of new Set([...keys, ...restoredKeys])) {
        const value = restored[key];
        if (value == null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
        notifyLearningStorage(key, true);
      }
    }
    // A returning account must not merge guest activity from the shared keys,
    // even when OWNER_KEY still names that same account. Consume its sign-out
    // snapshot only after restoring both values successfully.
    const signedOutStreak = read<Record<string, string | null> | null>(signedOutStreakKey(id), null);
    if (signedOutStreak) {
      for (const key of streakKeys) {
        const value = signedOutStreak[key];
        if (value == null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
        notifyLearningStorage(key, true);
      }
      localStorage.removeItem(signedOutStreakKey(id));
    }
    const cached = localStorage.getItem(accountProgressKey(id));
    // Only the first account imports the guest snapshot. Subsequent sessions use
    // their account's durable outbox, never the legacy migration source.
    if (cached || (owner && owner !== id)) {
      current = decodeProgress(arduinoCourse, cached);
    }
    write(accountProgressKey(id), current);
    setLocal(current);
    localStorage.setItem(OWNER_KEY, id);
  }

  async function progressJob(id: string, version: number) {
    const { data, error } = await request(signal => supabase.from('learning_progress').select('payload,updated_at').eq('user_id', id).eq('course_id', arduinoCourse.id).abortSignal(signal).maybeSingle());
    if (!valid(version)) return;
    check(error);
    // Decode remote JSON with exactly the same validation as local storage.
    const remote = data ? decodeProgress(arduinoCourse, JSON.stringify(data.payload)) : null;
    if (remote && data && !remote.updated_at) remote.updated_at = data.updated_at;
    const merged = remote ? mergeProgress(current, remote) : stampProgress(current, current);
    if (remote && !sameProgress(merged, remote) && time(merged.updated_at) <= time(data?.updated_at)) {
      merged.updated_at = nextTime(data?.updated_at, merged.updated_at);
    }
    current = merged;
    setLocal(merged);
    // Persist before networking, including clocks, so reloads cannot lose queued edits.
    write(accountProgressKey(id), merged);
    const result = await request(signal => supabase.from('learning_progress').upsert({
      user_id: id, course_id: arduinoCourse.id, payload: merged,
      updated_at: merged.updated_at ?? EPOCH,
    }, { onConflict: 'user_id,course_id' }).abortSignal(signal));
    if (!valid(version)) return;
    check(result.error);
    // The server can atomically accept a racing writer or union more completions.
    // Re-read by PK (not timestamp), preserving edits made while upload was in flight.
    const accepted = await request(signal => supabase.from('learning_progress').select('payload,updated_at').eq('user_id', id).eq('course_id', arduinoCourse.id).abortSignal(signal).maybeSingle());
    if (!valid(version)) return;
    check(accepted.error);
    if (accepted.data) {
      const server = decodeProgress(arduinoCourse, JSON.stringify(accepted.data.payload));
      server.updated_at ??= accepted.data.updated_at;
      current = mergeProgress(current, server);
      setLocal(current);
      write(accountProgressKey(id), current);
      if (!sameProgress(current, server)) pending.add('progress');
    }
  }

  async function projectsJob(id: string, version: number) {
    // A deletion outbox is separate from the list, so offline deletes survive reloads.
    const deleted = read<string[]>(PROJECT_DELETIONS_KEY, []);
    for (const projectId of deleted) {
      const files = await request(signal => supabase.from('project_files').delete().eq('project_id', projectId).abortSignal(signal));
      if (!valid(version)) return;
      check(files.error);
      const project = await request(signal => supabase.from('projects').delete().eq('id', projectId).eq('user_id', id).abortSignal(signal));
      if (!valid(version)) return;
      check(project.error);
    }
    const result = await request(signal => supabase.from('projects').select('id,name,profile_id,created_at,updated_at').eq('user_id', id).abortSignal(signal));
    if (!valid(version)) return;
    check(result.error);
    const tombstones = new Set(read<string[]>(PROJECT_DELETIONS_KEY, []));
    const merged = new Map(read<SavedProject[]>(PROJECT_LIST_KEY, []).filter(project => !tombstones.has(project.id)).map(project => [project.id, project]));
    for (const row of (result.data ?? []) as ProjectRow[]) {
      if (tombstones.has(row.id)) continue;
      const local = merged.get(row.id);
      if (!local || time(row.updated_at) > local.updatedAt) merged.set(row.id, {
        id: row.id, name: row.name, profileId: row.profile_id,
        createdAt: time(row.created_at), updatedAt: time(row.updated_at),
      });
    }
    const projects = [...merged.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    write(PROJECT_LIST_KEY, projects);
    if (projects.length) {
      const uploaded = await request(signal => supabase.from('projects').upsert(projects.map(project => ({
        id: project.id, user_id: id, name: project.name, profile_id: project.profileId,
        created_at: new Date(project.createdAt).toISOString(), updated_at: new Date(project.updatedAt).toISOString(),
      })), { onConflict: 'id' }).abortSignal(signal));
      if (!valid(version)) return;
      check(uploaded.error);
    }
    const accepted = await request(signal => supabase.from('projects').select('id,name,profile_id,created_at,updated_at').eq('user_id', id).abortSignal(signal));
    if (!valid(version)) return;
    check(accepted.error);
    const latest = new Map(read<SavedProject[]>(PROJECT_LIST_KEY, []).map(project => [project.id, project]));
    const stillDeleted = new Set(read<string[]>(PROJECT_DELETIONS_KEY, []));
    for (const row of (accepted.data ?? []) as ProjectRow[]) {
      const local = latest.get(row.id);
      if (!stillDeleted.has(row.id) && (!local || time(row.updated_at) >= local.updatedAt)) latest.set(row.id, {
        id: row.id, name: row.name, profileId: row.profile_id,
        createdAt: time(row.created_at), updatedAt: time(row.updated_at),
      });
    }
    const final = [...latest.values()].filter(project => !stillDeleted.has(project.id)).sort((a, b) => b.updatedAt - a.updatedAt);
    write(PROJECT_LIST_KEY, final);
    // A new delete may have arrived while uploading; never clear its intent.
    write(PROJECT_DELETIONS_KEY, read<string[]>(PROJECT_DELETIONS_KEY, []).filter(projectId => !deleted.includes(projectId)));
    for (const project of final) pending.add('files:' + project.id);
  }

  async function filesJob(projectId: string, id: string, version: number) {
    if (read<string[]>(PROJECT_DELETIONS_KEY, []).includes(projectId)) return;
    // Check ownership explicitly as well as relying on project_files RLS.
    const owner = await request(signal => supabase.from('projects').select('id').eq('id', projectId).eq('user_id', id).abortSignal(signal).maybeSingle());
    if (!valid(version)) return;
    check(owner.error);
    if (!owner.data) return;
    const result = await request(signal => supabase.from('project_files').select('path,contents,updated_at').eq('project_id', projectId).abortSignal(signal));
    if (!valid(version)) return;
    check(result.error);
    if (read<string[]>(PROJECT_DELETIONS_KEY, []).includes(projectId)) return;
    const key = PROJECT_FILES_PREFIX + projectId;
    const tombstoneKey = PROJECT_FILES_TOMBSTONES_PREFIX + projectId;
    function mergeFiles(rows: FileRow[]) {
      const files = read<Record<string, string>>(key, {});
      const clocks = read<Record<string, string>>(key + ':timestamps', {});
      const tombstones = new Map(read<ProjectFileTombstone[]>(tombstoneKey, []).map(item => [item.path, item.deleted_at]));
      for (const row of rows) {
        const deletedAt = tombstones.get(row.path);
        if (deletedAt && time(deletedAt) >= time(row.updated_at)) continue;
        // A genuinely newer remote edit wins over an older local deletion.
        if (deletedAt) tombstones.delete(row.path);
        if (!(row.path in files) || time(row.updated_at) >= time(clocks[row.path])) {
          files[row.path] = row.contents;
          clocks[row.path] = row.updated_at;
        }
      }
      for (const path of Object.keys(files)) clocks[path] ??= EPOCH;
      write(tombstoneKey, [...tombstones].map(([path, deleted_at]) => ({ path, deleted_at })));
      write(key + ':timestamps', clocks);
      write(key, files);
    }
    mergeFiles((result.data ?? []) as FileRow[]);
    const deleted = read<ProjectFileTombstone[]>(tombstoneKey, []);
    for (const tombstone of deleted) {
      // Bound the delete by its clock so a racing newer remote write survives.
      const removed = await request(signal => supabase.from('project_files').delete()
        .eq('project_id', projectId).eq('path', tombstone.path).lte('updated_at', tombstone.deleted_at).abortSignal(signal));
      if (!valid(version)) return;
      check(removed.error);
      // A second removal/recreation while this request ran owns its own intent.
      write(tombstoneKey, read<ProjectFileTombstone[]>(tombstoneKey, []).filter(item =>
        item.path !== tombstone.path || item.deleted_at !== tombstone.deleted_at));
    }
    if (read<string[]>(PROJECT_DELETIONS_KEY, []).includes(projectId)) return;
    // Re-read after awaits: an edit or reset may have arrived during deletion.
    const files = read<Record<string, string>>(key, {});
    const clocks = read<Record<string, string>>(key + ':timestamps', {});
    if (Object.keys(files).length) {
      const uploaded = await request(signal => supabase.from('project_files').upsert(Object.entries(files).map(([path, contents]) => ({
        project_id: projectId, path, contents, updated_at: clocks[path],
      })), { onConflict: 'project_id,path' }).abortSignal(signal));
      if (!valid(version)) return;
      check(uploaded.error);
    }
    const accepted = await request(signal => supabase.from('project_files').select('path,contents,updated_at').eq('project_id', projectId).abortSignal(signal));
    if (!valid(version)) return;
    check(accepted.error);
    if (read<string[]>(PROJECT_DELETIONS_KEY, []).includes(projectId)) return;
    mergeFiles((accepted.data ?? []) as FileRow[]);
  }

  async function streakJob(id: string, version: number) {
    const result = await request(signal => supabase.from('streaks').select('last_active_day,count,weekly,updated_at').eq('user_id', id).abortSignal(signal).maybeSingle());
    if (!valid(version)) return;
    check(result.error);
    const row = result.data as StreakRow | null;
    const empty: StreakState = { lastActiveDay: '', count: 0, weekly: [] };
    const local = read<StreakState>(STREAK_KEY, empty);
    const remote = row ? { lastActiveDay: row.last_active_day ?? '', count: row.count, weekly: row.weekly ?? [] } : null;
    const merged = remote ? mergeStreaks(local, remote) : local;
    let clock = read<string>(STREAK_KEY + ':updated_at', EPOCH);
    if (row && !same(merged, remote) && time(clock) <= time(row.updated_at)) clock = nextTime(row.updated_at);
    else if (row && same(merged, remote)) clock = row.updated_at;
    write(STREAK_KEY + ':updated_at', clock);
    write(STREAK_KEY, merged);
    const uploaded = await request(signal => supabase.from('streaks').upsert({
      user_id: id, last_active_day: merged.lastActiveDay || null, count: merged.count, weekly: merged.weekly, updated_at: clock,
    }, { onConflict: 'user_id' }).abortSignal(signal));
    if (!valid(version)) return;
    check(uploaded.error);
    const accepted = await request(signal => supabase.from('streaks').select('last_active_day,count,weekly,updated_at').eq('user_id', id).abortSignal(signal).maybeSingle());
    if (!valid(version)) return;
    check(accepted.error);
    if (accepted.data) {
      const server: StreakState = { lastActiveDay: accepted.data.last_active_day ?? '', count: accepted.data.count, weekly: accepted.data.weekly ?? [] };
      const latest = mergeStreaks(read<StreakState>(STREAK_KEY, empty), server);
      write(STREAK_KEY, latest);
      if (!same(latest, server)) pending.add('streak');
      else write(STREAK_KEY + ':updated_at', accepted.data.updated_at);
    }
  }

  async function flush() {
    if (disposed || running || !userId || !online()) return;
    running = true;
    const version = generation;
    const id = userId;
    try {
      while (pending.size && valid(version) && online()) {
        const job = pending.values().next().value!;
        pending.delete(job);
        try {
          if (job === 'progress') await progressJob(id, version);
          else if (job === 'projects') await projectsJob(id, version);
          else if (job === 'streak') await streakJob(id, version);
          else await filesJob(job.slice(6), id, version);
          if (!valid(version)) break;
          attempts = 0;
        } catch (error) {
          if (!valid(version)) break;
          pending.add(job);
          report(error);
          retry = setTimeout(() => { retry = undefined; void flush(); }, Math.min(30_000, 1000 * 2 ** Math.min(attempts++, 5)));
          return;
        }
      }
      if (valid(version) && pending.size === 0) onSynced?.();
    } finally {
      running = false;
      // A sign-out/in during an in-flight request must start the NEW user's jobs.
      if (!disposed && generation !== version) void flush();
    }
  }

  function enqueue(job: string) {
    if (disposed) return;
    pending.add(job);
    if (!retry) void flush();
  }
  const controller: ProgressSyncController = {
    onSignIn(user) {
      if (disposed || user?.id === userId || (!user && userId === null)) return;
      generation++;
      abortRequests();
      const previousUserId = userId;
      userId = user?.id ?? null;
      pending.clear();
      clearTimeout(retry); retry = undefined;
      clearTimeout(debounce);
      if (!userId) {
        try {
          // Preserve offline account work, then detach the shared streak keys
          // before guests can interact. Keep OWNER_KEY for project isolation.
          const snapshot = Object.fromEntries(streakKeys.map(key => [key, localStorage.getItem(key)]));
          localStorage.setItem(signedOutStreakKey(previousUserId!), JSON.stringify(snapshot));
          for (const key of streakKeys) {
            localStorage.removeItem(key);
            notifyLearningStorage(key, true);
          }
        } catch (error) { report(error); }
        return;
      }
      try {
        current = mergeProgress(current, getLocal());
        activateAccount(userId);
      } catch (error) {
        // Block cross-account uploads if isolation storage is unavailable.
        userId = null;
        report(error);
        return;
      }
      pending.add('progress'); pending.add('projects'); pending.add('streak');
      void flush();
    },
    push(progress) {
      if (disposed || !userId) return;
      const next = stampProgress(progress, current);
      const changed = !same(next, current);
      current = next;
      try {
        write(accountProgressKey(userId), next);
        if (!same(next, progress)) setLocal(next);
      } catch (error) { report(error); }
      if (!changed) return;
      clearTimeout(debounce);
      debounce = setTimeout(() => enqueue('progress'), 1000);
    },
    syncProjects: () => enqueue('projects'),
    syncProjectFiles(projectId) {
      if (disposed) return;
      // Upsert parent rows first for projects created while offline.
      pending.add('projects');
      enqueue('files:' + projectId);
    },
    syncStreak: () => enqueue('streak'),
    dispose() {
      disposed = true; generation++;
      abortRequests();
      clearTimeout(debounce); clearTimeout(retry);
      pending.clear();
      unsubscribe();
      window.removeEventListener('online', resume);
      window.removeEventListener('focus', resume);
    },
  };
  const resume = () => { clearTimeout(retry); retry = undefined; void flush(); };
  const unsubscribe = subscribeLearningStorage((key, remote) => {
    if (remote || disposed) return;
    if (key === PROJECT_LIST_KEY) controller.syncProjects();
    else if (key.startsWith(PROJECT_FILES_PREFIX) && !key.endsWith(':timestamps')) controller.syncProjectFiles(key.slice(PROJECT_FILES_PREFIX.length));
    else if (key === STREAK_KEY) controller.syncStreak();
    else if (userId && key === accountProgressKey(userId)) {
      try {
        const incoming = decodeProgress(arduinoCourse, localStorage.getItem(key));
        current = mergeProgress(current, incoming);
        setLocal(current);
        write(key, current);
        enqueue('progress');
      } catch (error) { report(error); }
    }
  });
  window.addEventListener('online', resume);
  window.addEventListener('focus', resume);
  return controller;
}
