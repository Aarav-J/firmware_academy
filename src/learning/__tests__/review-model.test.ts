import { describe, expect, it } from 'vitest';
import { decodeReviews, reviewSteps, REVIEW_STORAGE_KEY } from '../review-model';

describe('curriculum review inventory', () => {
  it('has a unique deep link for every authored step', () => {
    expect(reviewSteps.length).toBeGreaterThan(100);
    expect(new Set(reviewSteps.map(step => step.key)).size).toBe(reviewSteps.length);
    expect(new Set(reviewSteps.map(step => step.step.kind))).toEqual(new Set(['read', 'explore', 'predict', 'exercise', 'circuit', 'project']));
  });
  it('uses a dedicated QA key, not learner progress storage', () => {
    expect(REVIEW_STORAGE_KEY).toBe('firmware-academy:qa-review:v1');
  });
  it('recovers from corrupt storage and rejects invalid entries', () => {
    for (const raw of [null, '{', 'null', '[]', '42']) expect(decodeReviews(raw)).toEqual({});
    expect(decodeReviews(JSON.stringify({ bad: { status: 'done' }, alsoBad: null }))).toEqual({});
  });
  it('round-trips notes and review status without changing content', () => {
    const record = { [reviewSteps[0].key]: { status: 'needs-work', note: 'Controls overflow on mobile.', updatedAt: '2026-12-08T00:00:00Z' } };
    expect(decodeReviews(JSON.stringify(record))).toEqual(record);
  });
});
