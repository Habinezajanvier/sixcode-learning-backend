import { PublicationStatus } from '@/common/constants.common';

export interface PublishableExercise {
  title: string;
  status: PublicationStatus;
  assessmentProfileId: string | null;
  languageCount: number;
}

export function publicationErrors(
  endAt: Date,
  exercises: PublishableExercise[],
  now: Date,
) {
  const errors: string[] = [];

  if (endAt <= now) errors.push('This contest has already ended');
  if (!exercises.length) {
    errors.push('A contest needs at least one exercise to be published');
  }

  for (const exercise of exercises) {
    if (exercise.status !== PublicationStatus.PUBLISHED) {
      errors.push(`"${exercise.title}" is not published`);
    }
    if (!exercise.assessmentProfileId) {
      errors.push(`"${exercise.title}" has no assessment profile`);
    }
    if (!exercise.languageCount) {
      errors.push(`"${exercise.title}" has no language to run submissions in`);
    }
  }

  return errors;
}
