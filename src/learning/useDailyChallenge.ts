import { useEffect, useMemo, useState } from 'react';
import { supabase } from './auth';
import { getDailyChallenge, localDateKey } from './daily-challenge';
import { dailyChallengeStorageKey, dailyChallengeXp, readDailyChallengeResults, syncDailyChallenges } from './dailyChallengeSync';
import { markStreakHit } from './LearnerHome';
import { subscribeLearningStorage } from './syncStorage';

/** Midnight follows the learner's local calendar, including while a tab stays open. */
export function useDailyChallenge(userId: string | null) {
  const [dateKey, setDateKey] = useState(localDateKey);
  const [snapshot, setSnapshot] = useState(() => ({ userId, results: readDailyChallengeResults(userId) }));
  const [syncPending, setSyncPending] = useState(false);
  const results = snapshot.userId === userId ? snapshot.results : readDailyChallengeResults(userId);
  const challenge = useMemo(() => {
    const [year, month, day] = dateKey.split('-').map(Number);
    return getDailyChallenge(new Date(year, month - 1, day, 12));
  }, [dateKey]);

  useEffect(() => {
    let alive = true;
    let syncing = false;
    const refresh = () => {
      if (!alive) return;
      setDateKey(localDateKey());
      setSnapshot({ userId, results: readDailyChallengeResults(userId) });
    };
    const sync = async () => {
      refresh();
      if (!userId || syncing) return;
      syncing = true;
      try {
        const merged = await syncDailyChallenges({ userId, supabase });
        if (alive) {
          setSyncPending(false);
          if (merged[localDateKey()]) markStreakHit();
          refresh();
        }
      } catch { if (alive) setSyncPending(true); }
      finally { syncing = false; }
    };
    setSyncPending(false);
    void sync();
    const unsubscribe = subscribeLearningStorage(key => { if (key === dailyChallengeStorageKey(userId)) refresh(); });
    const timer = window.setInterval(() => { if (localDateKey() !== dateKey) void sync(); }, 30_000);
    window.addEventListener('focus', sync);
    window.addEventListener('online', sync);
    return () => { alive = false; unsubscribe(); window.clearInterval(timer); window.removeEventListener('focus', sync); window.removeEventListener('online', sync); };
  }, [userId, dateKey]);

  return { challenge, results, xp: dailyChallengeXp(results), syncPending };
}
