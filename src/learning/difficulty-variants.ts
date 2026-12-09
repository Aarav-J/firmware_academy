import type { ExerciseStep, ExerciseVariant, ExerciseVariantContent, LearningProgress, ProjectStep } from './types';

type VariantStep = ExerciseStep | ProjectStep;

export const EXERCISE_VARIANTS: ExerciseVariant[] = ['guided', 'challenge', 'unassisted'];
export const HINT_FAILURE_BUDGET = 2;
export const variantLabels: Record<ExerciseVariant, string> = { guided: 'Guided', challenge: 'Challenge', unassisted: 'Unassisted' };

export function availableVariants(step: VariantStep): ExerciseVariant[] {
  return EXERCISE_VARIANTS.filter(variant => variant === 'guided' || step.variants?.[variant]);
}

export function chosenVariant(step: VariantStep, progress: LearningProgress, key: string): ExerciseVariant {
  const choice = progress.variantChoices[key];
  return availableVariants(step).includes(choice) ? choice : 'guided';
}

export function variantContent(step: VariantStep, variant: ExerciseVariant): ExerciseVariantContent {
  return step.variants?.[variant] ?? { starterCode: step.starterCode, hints: step.kind === 'exercise' ? step.hints : [] };
}

export const hintKey = (key: string, variant: ExerciseVariant) => `${key}:${variant}`;

/** Replacing a modified draft always needs consent; cancelling is a complete no-op. */
export function selectVariant<T extends LearningProgress>(progress: T, key: string, step: VariantStep, next: ExerciseVariant, confirmReplace: () => boolean): T {
  const current = chosenVariant(step, progress, key);
  if (next === current || !availableVariants(step).includes(next)) return progress;
  const draft = progress.drafts[key];
  if (draft !== undefined && draft !== variantContent(step, current).starterCode && !confirmReplace()) return progress;
  return {
    ...progress,
    variantChoices: { ...progress.variantChoices, [key]: next },
    drafts: { ...progress.drafts, [key]: variantContent(step, next).starterCode },
    completedSteps: progress.completedSteps.filter(item => item !== key),
  };
}

/** Failure counts are scoped to a mounted step+variant; unlocked hints are durable. */
export function revealHintAfterFailures<T extends LearningProgress>(progress: T, key: string, variant: ExerciseVariant, failures: number): T {
  const id = hintKey(key, variant);
  if (failures < HINT_FAILURE_BUDGET || progress.hintsRevealed[id]) return progress;
  return { ...progress, hintsRevealed: { ...progress.hintsRevealed, [id]: true } };
}
