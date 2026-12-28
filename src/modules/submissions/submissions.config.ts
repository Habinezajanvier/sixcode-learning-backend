import { ConfigService } from '@nestjs/config';

export const SUBMISSION_SETTINGS = Symbol('SUBMISSION_SETTINGS');

export interface SubmissionSettings {
  maxActivePerLearner: number;
}

function positiveInt(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadSubmissionSettings(
  config: ConfigService,
): SubmissionSettings {
  return {
    maxActivePerLearner: positiveInt(
      config.get('SUBMISSIONS_MAX_ACTIVE_PER_LEARNER'),
      3,
    ),
  };
}
