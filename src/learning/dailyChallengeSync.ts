import type { SupabaseClient } from '@supabase/supabase-js';
import { markStreakHit } from './LearnerHome';
import { localDateKey, type Challenge } from './daily-challenge';
import { notifyLearningStorage } from './syncStorage';

export const DAILY_CHALLENGE_KEY = 'firmware-academy:daily-challenge:v1';
export const dailyChallengeStorageKey = (userId: string | null = null) => userId ? `${DAILY_CHALLENGE_KEY}:account:${userId}` : DAILY_CHALLENGE_KEY;
export type DailyChallengeResult = { date_key: string; challenge_id: string; completed_at: string; xp: number; synced: boolean };
export type DailyChallengeResults = Record<string, DailyChallengeResult>;
type SyncOptions = { userId?: string | null; supabase?: SupabaseClient | null };
const valid = (value: unknown): value is DailyChallengeResult => {
  if (!value || typeof value !== 'object') return false;
  const row = value as DailyChallengeResult;
  return /^\d{4}-\d{2}-\d{2}$/.test(row.date_key) && typeof row.challenge_id === 'string' && !!row.challenge_id && Number.isFinite(Date.parse(row.completed_at)) && Number.isInteger(row.xp) && row.xp >= 0;
};

export function readDailyChallengeResults(userId: string | null = null): DailyChallengeResults {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(dailyChallengeStorageKey(userId)) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([key, value]) => valid(value) && key === value.date_key));
  } catch { return {}; }
}

function writeResults(userId: string | null, results: DailyChallengeResults) {
  const key = dailyChallengeStorageKey(userId);
  // Don't claim a durable XP award if storage is unavailable or full.
  localStorage.setItem(key, JSON.stringify(results));
  notifyLearningStorage(key);
}

export function dailyChallengeXp(results: DailyChallengeResults): number {
  return Object.values(results).reduce((sum, result) => sum + result.xp, 0);
}

/** Read the account ledger (including today), then replay the durable offline outbox.
 * Never import a guest or another account's results implicitly. Inserts ignore PK
 * conflicts: replays, retries and simultaneous tabs cannot create another award.
 */
export async function syncDailyChallenges({ userId = null, supabase }: SyncOptions): Promise<DailyChallengeResults> {
  if (!userId || !supabase) return readDailyChallengeResults(userId);
  const { data, error } = await supabase.from('daily_challenge_results')
    .select('date_key,challenge_id,completed_at,xp').eq('user_id', userId);
  if (error) throw error;
  const remote: DailyChallengeResults = {};
  for (const row of data ?? []) {
    if (valid(row)) remote[row.date_key] = { ...row, synced: true };
  }
  // Re-read after I/O so an activity completed while signing in isn't lost.
  const local = readDailyChallengeResults(userId);
  const pending = Object.values(local).filter(row => !row.synced && !remote[row.date_key]);
  if (pending.length) {
    const { error: insertError } = await supabase.from('daily_challenge_results').upsert(
      pending.map(({ synced: _synced, ...row }) => ({ ...row, user_id: userId })),
      { onConflict: 'user_id,date_key,challenge_id', ignoreDuplicates: true },
    );
    if (insertError) throw insertError;
    // Fetch canonical rows; a concurrent device may have inserted first.
    const { data: canonical, error: readError } = await supabase.from('daily_challenge_results')
      .select('date_key,challenge_id,completed_at,xp').eq('user_id', userId);
    if (readError) throw readError;
    for (const row of canonical ?? []) if (valid(row)) remote[row.date_key] = { ...row, synced: true };
  }
  const merged = { ...readDailyChallengeResults(userId), ...remote };
  writeResults(userId, merged);
  return merged;
}

export async function completeDailyChallenge(challenge: Challenge, { userId = null, supabase }: SyncOptions = {}) {
  if (challenge.dateKey !== localDateKey()) throw new Error('A new day has started. Open today’s challenge to earn XP.');
  const results = readDailyChallengeResults(userId);
  const previous = results[challenge.dateKey];
  const result: DailyChallengeResult = previous ?? {
    date_key: challenge.dateKey, challenge_id: challenge.id,
    completed_at: new Date().toISOString(), xp: challenge.xp, synced: false,
  };
  if (!previous) writeResults(userId, { ...results, [challenge.dateKey]: result });
  // Guest results stay in their own ledger. STREAK_KEY is the account sync
  // working set, so touching it here could upload guest activity on sign-in.
  if (userId) markStreakHit(challenge.dateKey);
  let synced = !userId;
  if (userId && supabase) {
    try { await syncDailyChallenges({ userId, supabase }); synced = true; }
    catch { /* The account-scoped local record is the durable outbox. Retry on focus/online. */ }
  }
  return { result, awardedXp: previous ? 0 : challenge.xp, synced };
}
