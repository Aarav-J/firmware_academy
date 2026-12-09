import type { Course } from './types';

export function readWordCount(paragraphs: string[]): number {
  return paragraphs.reduce((total, paragraph) => total + (paragraph.match(/\S+/g)?.length ?? 0), 0);
}

/** A reading pause never hides, dismisses, or marks lesson content complete. */
export function splitLongRead(paragraphs: string[]): { before: string[]; after: string[] } | null {
  const words = readWordCount(paragraphs);
  // An authored Markdown thematic break already provides a visual pause.
  if (paragraphs.some(paragraph => /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/m.test(paragraph))) return null;
  if (words <= 550 && paragraphs.length <= 8) return null;

  if (paragraphs.length > 1) {
    const midpoint = Math.ceil(paragraphs.length / 2);
    return { before: paragraphs.slice(0, midpoint), after: paragraphs.slice(midpoint) };
  }

  // Even a single unusually long paragraph gets a pause, without dropping text.
  const paragraph = paragraphs[0];
  const tokens = [...paragraph.matchAll(/\S+/g)];
  const midpoint = tokens[Math.ceil(tokens.length / 2)].index!;
  return { before: [paragraph.slice(0, midpoint)], after: [paragraph.slice(midpoint)] };
}

/** Author feedback only: never modifies the course or rejects a build. */
export function auditReadSteps(course: Course): void {
  if (!import.meta.env?.DEV) return;
  for (const unit of course.units) {
    for (const lesson of unit.lessons) {
      for (const step of lesson.steps) {
        if (step.kind !== 'read') continue;
        const words = readWordCount(step.paragraphs);
        const divider = splitLongRead(step.paragraphs) !== null;
        console.info(`[Reading audit] ${lesson.id}/${step.id}: ${words} words; Take a breath divider: ${divider ? 'yes' : 'no'}`);
        if (words > 900) console.warn(`[Reading audit] ${lesson.id}/${step.id} exceeds 900 words (${words}). Consider a shorter read step.`);
      }
    }
  }
}
