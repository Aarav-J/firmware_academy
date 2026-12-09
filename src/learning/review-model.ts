import { arduinoCourse } from './course';

export const REVIEW_STORAGE_KEY = 'firmware-academy:qa-review:v1';
export type ReviewStatus = 'unreviewed' | 'approved' | 'needs-work';
export type ReviewEntry = { status: ReviewStatus; note: string; updatedAt: string };
export type ReviewRecords = Record<string, ReviewEntry>;
export const reviewSteps = arduinoCourse.units.flatMap(unit => unit.lessons.flatMap(lesson => lesson.steps.map(step => ({
  unit, lesson, step, key: `${lesson.id}/${step.id}`,
}))));
export function decodeReviews(raw: string | null): ReviewRecords {
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry && typeof entry === 'object'
      && ['unreviewed', 'approved', 'needs-work'].includes(entry.status) && typeof entry.note === 'string' && typeof entry.updatedAt === 'string'));
  } catch { return {}; }
}
