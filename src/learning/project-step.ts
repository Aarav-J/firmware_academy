import type { ExerciseStep, ProjectStep } from './types';

/** Projects use the same workbench and evidence checks, not SavedProject storage. */
export function asExerciseStep(step: ExerciseStep | ProjectStep): ExerciseStep {
  if (step.kind === 'exercise') return step;
  return {
    kind: 'exercise',
    id: step.id,
    title: step.title,
    paragraphs: [step.description],
    starterCode: step.starterCode,
    variants: step.variants,
    hardware: step.hardware,
    goals: step.goals,
    hints: [],
  };
}
