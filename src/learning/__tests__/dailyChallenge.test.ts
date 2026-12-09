import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import LearningApp from '../LearningApp';
import { LearnerHome } from '../LearnerHome';
import { arduinoCourse } from '../course';
import { initialProgress, PROGRESS_STORAGE_KEY } from '../progress';
import { accountProgressKey, initProgressSync } from '../progressSync';
import type { LearningProgress, LearningWorkspace } from '../types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { CHALLENGE_SEEDS, ChallengeEvidence, challengeExercise, getDailyChallenge, localDateKey, type Challenge } from '../daily-challenge';
import { completeDailyChallenge, DAILY_CHALLENGE_KEY, dailyChallengeStorageKey, dailyChallengeXp, readDailyChallengeResults, syncDailyChallenges } from '../dailyChallengeSync';
import { markStreakHit, STREAK_KEY } from '../LearnerHome';
import type { TraceEvent } from '../../contracts';
import type { WorkbenchObservation } from '../types';

vi.mock('../auth', () => ({
  supabase: null, supabaseConfigured: false, AUTH_RETURN_HASH_KEY: 'auth-return',
  displayName: () => null, avatarUrl: () => null,
  signInWithProvider: vi.fn(), signOut: vi.fn(),
}));

vi.mock('../../App', () => ({ default: ({ learning }: { learning: LearningWorkspace }) => createElement('button', {
  onClick: () => {
    for (const [index, char] of ['A', '\r', '\n', 'B', '\n'].entries()) learning.onObservation({
      built: true, state: 'running', timeUs: 4_000_000 + index * 50_000, pins: Array(20).fill(0), trace: [],
      lastSerialCommand: char, serial: index === 4 ? 'A\r\nB\r\n' : '',
    });
  },
}, 'Supply simulator observations') }));

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, value); },
    removeItem: (key: string) => { storage.delete(key); },
  });
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 4, 18, 12));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const today = () => getDailyChallenge(new Date());
const seed = (id: string): Challenge => ({ ...CHALLENGE_SEEDS.find(item => item.id === id)!, dateKey: localDateKey(), environment: 'arduino-uno' });
const pin = (pin: number, timeUs: number, level: 0 | 1): TraceEvent => ({ type: 'pin', pin, timeUs, level });
const observation = (overrides: Partial<WorkbenchObservation> = {}): WorkbenchObservation => ({ built: true, state: 'running', timeUs: 4_000_000, pins: Array(20).fill(0), trace: [], serial: '', ...overrides });
const settle = (evidence: ChallengeEvidence, value: WorkbenchObservation) => {
  evidence.observe(value);
  evidence.observe({ ...value, timeUs: value.timeUs + 25_000 });
};

function database() {
  const rows: Record<string, unknown>[] = [];
  let fail = false;
  const insert = vi.fn();
  const select = vi.fn();
  const from = vi.fn((table: string) => {
    expect(table).toBe('daily_challenge_results');
    let owner: string | undefined;
    let incoming: Record<string, unknown>[] | undefined;
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn((key: string, value: string) => { expect(key).toBe('user_id'); owner = value; return query; }),
      upsert: vi.fn((payload: Record<string, unknown>[], options: unknown) => { insert(payload, options); incoming = payload; return query; }),
      then(resolve: (value: unknown) => unknown, reject: (cause: unknown) => unknown) {
        return Promise.resolve().then(() => {
          if (fail) return { data: null, error: new Error('Offline') };
          if (incoming) {
            for (const row of incoming) if (!rows.some(existing => ['user_id', 'date_key', 'challenge_id'].every(key => existing[key] === row[key]))) rows.push(row);
            return { data: null, error: null };
          }
          select(owner);
          return { data: rows.filter(row => row.user_id === owner).map(({ user_id: _user, ...row }) => row), error: null };
        }).then(resolve, reject);
      },
    };
    return query;
  });
  return { client: { from } as unknown as SupabaseClient, rows, insert, select, setOffline: (value: boolean) => { fail = value; } };
}

describe('daily rotation', () => {
  it('is deterministic for the same local date, regardless of time', () => {
    expect(getDailyChallenge(new Date(2026, 4, 18, 0, 1))).toEqual(getDailyChallenge(new Date(2026, 4, 18, 23, 59)));
    expect(today()).toEqual(today());
    expect(today().dateKey).toBe('2026-05-18');
  });

  it('rotates through seven distinct real tasks, repeating on day eight', () => {
    const days = Array.from({ length: 8 }, (_, index) => getDailyChallenge(new Date(2026, 2, 7 + index, 12)));
    expect(new Set(days.slice(0, 7).map(day => day.id)).size).toBe(7);
    expect(days[0].id).toBe(days[7].id);
    for (const day of days) {
      expect(day.environment).toBe('arduino-uno');
      expect(challengeExercise(day).goals).toEqual([day.goal]);
      expect(day.starterCode).toContain('void loop()');
    }
  });

  it('uses local date parts across month/year boundaries and rejects invalid dates', () => {
    expect(localDateKey(new Date(2025, 11, 31, 23, 59))).toBe('2025-12-31');
    expect(localDateKey(new Date(2026, 0, 1, 0, 0))).toBe('2026-01-01');
    expect(() => getDailyChallenge(new Date(NaN))).toThrow(RangeError);
  });
});

describe('completion ledger', () => {
  it('persists guest completion by day and never double-grants on replay or reload', async () => {
    const challenge = today();
    expect((await completeDailyChallenge(challenge)).awardedXp).toBe(challenge.xp);
    expect(JSON.parse(localStorage.getItem(DAILY_CHALLENGE_KEY)!)[challenge.dateKey].challenge_id).toBe(challenge.id);
    expect((await completeDailyChallenge(challenge)).awardedXp).toBe(0);
    expect(dailyChallengeXp(readDailyChallengeResults())).toBe(challenge.xp);
    expect(Object.keys(readDailyChallengeResults())).toEqual([challenge.dateKey]);
  });

  it('increments the signed-in account streak on first completion and not again that day', async () => {
    const options = { userId: 'learner' };
    localStorage.setItem(STREAK_KEY, JSON.stringify({ lastActiveDay: '2026-05-17', count: 4, weekly: ['2026-05-17'] }));
    await completeDailyChallenge(today(), options);
    expect(JSON.parse(localStorage.getItem(STREAK_KEY)!)).toEqual({ lastActiveDay: '2026-05-18', count: 5, weekly: ['2026-05-17', '2026-05-18'] });
    markStreakHit(); // A lesson on the same day shares the streak.
    await completeDailyChallenge(today(), options);
    expect(JSON.parse(localStorage.getItem(STREAK_KEY)!).count).toBe(5);
    vi.setSystemTime(new Date(2026, 4, 19, 12));
    await completeDailyChallenge(today(), options);
    expect(JSON.parse(localStorage.getItem(STREAK_KEY)!).count).toBe(6);
  });

  it('calls Supabase sync for signed-in completion with an idempotent conflict key', async () => {
    const db = database();
    const challenge = today();
    const options = { userId: 'learner', supabase: db.client };
    const first = await completeDailyChallenge(challenge, options);
    expect(first.synced).toBe(true);
    expect(db.select).toHaveBeenCalledWith('learner');
    expect(db.insert).toHaveBeenCalledWith([expect.objectContaining({ user_id: 'learner', challenge_id: challenge.id, xp: challenge.xp })], { onConflict: 'user_id,date_key,challenge_id', ignoreDuplicates: true });
    expect(localStorage.getItem(DAILY_CHALLENGE_KEY)).toBeNull();
    expect(readDailyChallengeResults('learner')[challenge.dateKey].synced).toBe(true);
    expect((await completeDailyChallenge(challenge, options)).awardedXp).toBe(0);
    expect(db.rows).toHaveLength(1);
    expect(dailyChallengeXp(readDailyChallengeResults('learner'))).toBe(challenge.xp);
  });

  it('reads today from the account on sign-in and does not re-award a remote completion', async () => {
    const db = database();
    const challenge = today();
    db.rows.push({ user_id: 'learner', date_key: challenge.dateKey, challenge_id: challenge.id, completed_at: new Date().toISOString(), xp: challenge.xp });
    const results = await syncDailyChallenges({ userId: 'learner', supabase: db.client });
    expect(results[challenge.dateKey].synced).toBe(true);
    expect((await completeDailyChallenge(challenge, { userId: 'learner', supabase: db.client })).awardedXp).toBe(0);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('retains offline account rewards and uploads once after reconnect', async () => {
    const db = database();
    db.setOffline(true);
    const options = { userId: 'learner', supabase: db.client };
    const challenge = today();
    expect((await completeDailyChallenge(challenge, options)).synced).toBe(false);
    const completedAt = readDailyChallengeResults('learner')[challenge.dateKey].completed_at;
    expect(readDailyChallengeResults('learner')[challenge.dateKey].synced).toBe(false);
    db.setOffline(false);
    await syncDailyChallenges(options);
    await syncDailyChallenges(options);
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0].completed_at).toBe(completedAt);
  });

  it('isolates guest and account caches and never imports another account', async () => {
    const db = database();
    await completeDailyChallenge(today());
    await syncDailyChallenges({ userId: 'first', supabase: db.client });
    expect(readDailyChallengeResults('first')).toEqual({});
    await completeDailyChallenge(today(), { userId: 'first', supabase: db.client });
    await syncDailyChallenges({ userId: 'second', supabase: db.client });
    expect(readDailyChallengeResults('second')).toEqual({});
    expect(db.rows).toHaveLength(1);
    expect(dailyChallengeStorageKey('first')).not.toBe(dailyChallengeStorageKey('second'));
  });

  it('rejects stale daily tasks after midnight without awarding XP', async () => {
    const challenge = today();
    vi.setSystemTime(new Date(2026, 4, 19, 0, 1));
    await expect(completeDailyChallenge(challenge)).rejects.toThrow('new day');
    expect(readDailyChallengeResults()).toEqual({});
  });

  it('does not claim a saved award when browser storage is full', async () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('Storage full'); });
    await expect(completeDailyChallenge(today())).rejects.toThrow('Storage full');
  });

  it('ignores malformed local completion records', () => {
    localStorage.setItem(DAILY_CHALLENGE_KEY, JSON.stringify({ '2026-05-18': { xp: 9000 }, nope: null }));
    expect(readDailyChallengeResults()).toEqual({});
    localStorage.setItem(DAILY_CHALLENGE_KEY, 'not json');
    expect(readDailyChallengeResults()).toEqual({});
  });
});

describe('live simulator verification', () => {
  it('does not accept a compiled but idle or unbuilt sketch for any challenge', () => {
    for (const item of CHALLENGE_SEEDS) {
      const challenge = seed(item.id);
      const evidence = new ChallengeEvidence();
      const value = observation({ built: false });
      evidence.observe(value);
      expect(evidence.assess(challenge, value).every(result => result.passed)).toBe(false);
    }
  });

  it('checks real echo output with CRLF rather than build success or source words', () => {
    const challenge = seed('serial-echo-lines');
    const evidence = new ChallengeEvidence();
    let value = observation();
    evidence.observe(value);
    expect(evidence.assess(challenge, value)[0].passed).toBe(false);
    for (const [index, char] of ['A', '\r', '\n', 'B', '\n'].entries()) {
      value = observation({ timeUs: 4_000_000 + index * 50_000, lastSerialCommand: char, serial: index === 4 ? 'A\r\nB\r\n' : '' });
      evidence.observe(value);
    }
    expect(evidence.assess(challenge, value)[0].passed).toBe(true);
    expect(evidence.assess(challenge, { ...value, serial: 'A\nB\n' })[0].passed).toBe(false);
  });

  it('requires both UART states and unknown-command retention, not just the final LED level', () => {
    const challenge = seed('uart-command-handler');
    const evidence = new ChallengeEvidence();
    let value = observation({ lastSerialCommand: '0' });
    evidence.observe(value);
    expect(evidence.assess(challenge, value)[0].passed).toBe(false);
    for (const [index, [command, level]] of ([['1', 1], ['?', 1], ['0', 0], ['?', 0]] as const).entries()) {
      const pins = Array(20).fill(0); pins[13] = level;
      value = observation({ timeUs: 5_000_000 + index * 50_000, lastSerialCommand: command, pins });
      settle(evidence, value);
    }
    expect(evidence.assess(challenge, value)[0].passed).toBe(true);
  });

  it('checks hysteresis history in both directions, not only an in-band snapshot', () => {
    const challenge = seed('hysteresis-state-machine');
    const evidence = new ChallengeEvidence();
    let value = observation({ analogVoltage: 2.5 });
    evidence.observe(value);
    expect(evidence.assess(challenge, value)[0].passed).toBe(false);
    for (const [index, [voltage, level]] of ([[1, 0], [2.5, 0], [4, 1], [2.5, 1]] as const).entries()) {
      const pins = Array(20).fill(0); pins[13] = level;
      value = observation({ timeUs: 5_000_000 + index * 50_000, analogVoltage: voltage, pins });
      settle(evidence, value);
    }
    expect(evidence.assess(challenge, value)[0].passed).toBe(true);
    const reset = { ...value, timeUs: 0 };
    evidence.observe(reset);
    expect(evidence.assess(challenge, reset)[0].passed).toBe(false);
  });

  it('checks 2 Hz PWM at both pot settings and rejects ordinary fast analogWrite PWM', () => {
    const challenge = seed('pot-2hz-pwm');
    const evidence = new ChallengeEvidence();
    const wave = (start: number, highUs: number, periodUs = 500_000) => Array.from({ length: 4 }, (_, index) => [pin(13, start + index * periodUs, 1), pin(13, start + index * periodUs + highUs, 0)]).flat();
    evidence.observe(observation({ analogVoltage: 1.25, timeUs: 0 }));
    let value = observation({ analogVoltage: 1.25, timeUs: 2_000_000, trace: wave(0, 125_000) });
    evidence.observe(value);
    expect(evidence.assess(challenge, value)[0].passed).toBe(false);
    evidence.observe(observation({ analogVoltage: 3.75, timeUs: 2_500_000 }));
    value = observation({ analogVoltage: 3.75, timeUs: 5_000_000, trace: wave(3_000_000, 375_000) });
    evidence.observe(value);
    expect(evidence.assess(challenge, value)[0].passed).toBe(true);
    value = observation({ analogVoltage: 3.75, timeUs: 6_000_000, trace: wave(5_000_000, 750, 1000) });
    evidence.observe(value);
    expect(evidence.assess(challenge, value)[0].passed).toBe(false);
  });

  it('requires under-5ms debounce response and one LED toggle per accepted press', () => {
    const challenge = seed('debounce-under-5ms');
    for (const latency of [2_000, 6_000]) {
      const evidence = new ChallengeEvidence();
      const trace = [pin(2, 0, 1), pin(13, 0, 0), ...[200_000, 400_000, 600_000].flatMap((time, index) => [pin(2, time, 0), pin(13, time + latency, index % 2 === 0 ? 1 : 0), pin(2, time + 100_000, 1)])].sort((a, b) => a.timeUs - b.timeUs);
      const value = observation({ trace, timeUs: 800_000, serial: '1\r\n2\r\n3\r\n' });
      evidence.observe(value);
      expect(evidence.assess(challenge, value)[0].passed).toBe(latency < 5_000);
    }
  });

  it('verifies nonblocking blink without treating pull-up initialization as a button release', () => {
    const challenge = seed('blink-without-delay');
    for (const latency of [2_000, 6_000]) {
      const evidence = new ChallengeEvidence();
      const trace = [pin(2, 0, 1), pin(12, 0, 0),
        ...[0, 1_000_000, 2_000_000].flatMap(time => [pin(13, time, 1), ...(time < 2_000_000 ? [pin(13, time + 250_000, 0)] : [])]),
        ...[300_000, 1_300_000].flatMap(time => [pin(2, time, 0), pin(12, time + latency, 1), pin(2, time + 100_000, 1), pin(12, time + 100_000 + latency, 0)]),
      ].sort((a, b) => a.timeUs - b.timeUs);
      const pins = Array(20).fill(0); pins[13] = 1;
      const value = observation({ trace, timeUs: 2_100_000, pins });
      evidence.observe(value);
      expect(evidence.assess(challenge, value)[0].passed).toBe(latency < 5_000);
    }
  });

  it('does not accept transient old pin states immediately after an ADC control change', () => {
    const challenge = seed('hysteresis-state-machine');
    const evidence = new ChallengeEvidence();
    for (const [index, [voltage, level]] of ([[1, 0], [2.5, 0], [4, 1]] as const).entries()) {
      const pins = Array(20).fill(0); pins[13] = level;
      settle(evidence, observation({ timeUs: 1_000_000 + index * 100_000, analogVoltage: voltage, pins }));
    }
    const pins = Array(20).fill(0); pins[13] = 1;
    evidence.observe(observation({ timeUs: 1_400_000, analogVoltage: 2.5, pins }));
    const actual = observation({ timeUs: 1_450_000, analogVoltage: 2.5 });
    evidence.observe(actual);
    expect(evidence.assess(challenge, actual)[0].passed).toBe(false);
  });

  it('requires three presses per timed alarm rather than accepting any two pulses', () => {
    const challenge = seed('three-press-alarm');
    for (const pressCount of [1, 3]) {
      const evidence = new ChallengeEvidence();
      const trace = [pin(2, 0, 1), pin(13, 0, 0), ...[1_000_000, 3_000_000].flatMap(start => [
        ...Array.from({ length: pressCount }, (_, index) => [pin(2, start - (pressCount - index) * 100_000, 0), pin(2, start - (pressCount - index) * 100_000 + 60_000, 1)]).flat(),
        pin(13, start - 99_000, 1), pin(13, start + 401_000, 0),
      ])].sort((a, b) => a.timeUs - b.timeUs);
      const value = observation({ trace });
      evidence.observe(value);
      expect(evidence.assess(challenge, value)[0].passed).toBe(pressCount === 3);
    }
  });
});


describe('daily challenge interface', () => {
  it('shows a real home card and its completed reward state', () => {
    const challenge = today();
    const start = vi.fn();
    const props = {
      // Daily cards belong to the returning-user dashboard, not first-run onboarding.
      course: arduinoCourse, progress: initialProgress(arduinoCourse), xp: 10, completedLessons: 0,
      onContinueLesson: vi.fn(), onOpenCourse: vi.fn(), onOpenProject: vi.fn(), onNewProject: vi.fn(), displayName: 'Learner',
      dailyChallenge: { ...challenge, completed: false }, onStartChallenge: start,
    };
    const view = render(createElement(LearnerHome, props));
    expect(screen.getByText(challenge.title)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start challenge' }));
    expect(start).toHaveBeenCalledOnce();
    view.rerender(createElement(LearnerHome, { ...props, dailyChallenge: { ...challenge, completed: true } }));
    expect(screen.getByText(`Completed · +${challenge.xp} XP`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Practice again' })).toBeTruthy();
  });

  it('gates signed-out direct #/challenge entry without mounting the workspace or mutating account state', () => {
    history.replaceState(null, '', '/#/challenge');
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
    const progress = JSON.stringify(initialProgress(arduinoCourse));
    localStorage.setItem(PROGRESS_STORAGE_KEY, progress);
    localStorage.setItem(accountProgressKey('learner'), progress);
    localStorage.setItem(STREAK_KEY, JSON.stringify({ lastActiveDay: '2026-05-17', count: 4, weekly: ['2026-05-17'] }));
    localStorage.setItem(STREAK_KEY + ':updated_at', JSON.stringify('2026-05-17T12:00:00Z'));
    const keys = [PROGRESS_STORAGE_KEY, accountProgressKey('learner'), STREAK_KEY, STREAK_KEY + ':updated_at', dailyChallengeStorageKey('learner'), DAILY_CHALLENGE_KEY];
    const before = keys.map(key => localStorage.getItem(key));
    render(createElement(LearningApp));
    expect(screen.getByRole('dialog', { name: 'Sign in to start building' })).toBeTruthy();
    expect(location.hash).toBe('#/challenge');
    expect(screen.queryByRole('button', { name: 'Supply simulator observations' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check work' })).toBeNull();
    expect(keys.map(key => localStorage.getItem(key))).toEqual(before);
    expect(dailyChallengeXp(readDailyChallengeResults('learner'))).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Close sign-in prompt' }));
    expect(screen.queryByRole('button', { name: 'Check work' })).toBeNull();
    expect(location.hash).toBe('#/challenge');
    expect(keys.map(key => localStorage.getItem(key))).toEqual(before);
  });

  it('preserves account streak and XP across sign-out, guest completion, and same-account sign-in', async () => {
    // Offline account work must survive sign-out without becoming guest state.
    vi.stubGlobal('navigator', { onLine: false });
    const db = database();
    let progress: LearningProgress = initialProgress(arduinoCourse);
    const controller = initProgressSync({ supabase: db.client, getLocal: () => progress, setLocal: value => { progress = value; } });
    try {
      controller.onSignIn({ id: 'learner' });
      await completeDailyChallenge(today(), { userId: 'learner' });
      const streak = localStorage.getItem(STREAK_KEY);
      const clock = localStorage.getItem(STREAK_KEY + ':updated_at');
      const accountProgress = localStorage.getItem(accountProgressKey('learner'));
      const accountResults = localStorage.getItem(dailyChallengeStorageKey('learner'));
      const xp = dailyChallengeXp(readDailyChallengeResults('learner'));
      controller.onSignIn(null);
      expect(localStorage.getItem(STREAK_KEY)).toBeNull();
      expect(localStorage.getItem(STREAK_KEY + ':updated_at')).toBeNull();
      vi.setSystemTime(new Date(2026, 4, 19, 12));
      await completeDailyChallenge(today());
      expect(readDailyChallengeResults()[today().dateKey]).toBeTruthy();
      expect(localStorage.getItem(STREAK_KEY)).toBeNull();
      expect(localStorage.getItem(STREAK_KEY + ':updated_at')).toBeNull();
      expect(localStorage.getItem(accountProgressKey('learner'))).toBe(accountProgress);
      expect(localStorage.getItem(dailyChallengeStorageKey('learner'))).toBe(accountResults);
      controller.onSignIn({ id: 'learner' });
      expect(localStorage.getItem(STREAK_KEY)).toBe(streak);
      expect(localStorage.getItem(STREAK_KEY + ':updated_at')).toBe(clock);
      expect(localStorage.getItem(accountProgressKey('learner'))).toBe(accountProgress);
      expect(dailyChallengeXp(readDailyChallengeResults('learner'))).toBe(xp);
      expect(db.insert).not.toHaveBeenCalled();
    } finally { controller.dispose(); }
  });
});
