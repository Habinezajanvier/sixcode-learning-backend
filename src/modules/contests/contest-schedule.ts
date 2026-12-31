import { ContestStatus } from '@/common/constants.common';
import type { ContestEntity } from '@/database/models/contests.models';

type Schedule = Pick<
  ContestEntity,
  | 'startAt'
  | 'endAt'
  | 'registrationStartAt'
  | 'registrationEndAt'
  | 'durationMinutes'
>;

const MINUTE = 60_000;

export function scheduleErrors(schedule: Schedule) {
  const { startAt, endAt, registrationStartAt, registrationEndAt } = schedule;
  const errors: string[] = [];

  if (startAt >= endAt) errors.push('startAt must be before endAt');
  if (
    registrationStartAt &&
    registrationEndAt &&
    registrationStartAt >= registrationEndAt
  ) {
    errors.push('registrationStartAt must be before registrationEndAt');
  }
  if (registrationEndAt && registrationEndAt > endAt) {
    errors.push('registrationEndAt must not be after endAt');
  }
  if (
    schedule.durationMinutes &&
    schedule.durationMinutes * MINUTE > endAt.getTime() - startAt.getTime()
  ) {
    errors.push('durationMinutes must fit between startAt and endAt');
  }

  return errors;
}

export const SCHEDULED_STATUSES = [
  ContestStatus.PUBLISHED,
  ContestStatus.SCHEDULED,
  ContestStatus.ACTIVE,
];

export const EXERCISES_REVEALED = [
  ContestStatus.ACTIVE,
  ContestStatus.ENDED,
  ContestStatus.FINALIZED,
];

export function scheduledStatus(
  contest: Pick<
    ContestEntity,
    'status' | 'startAt' | 'endAt' | 'registrationEndAt'
  >,
  now: Date,
) {
  if (!SCHEDULED_STATUSES.includes(contest.status)) return contest.status;
  if (now >= contest.endAt) return ContestStatus.ENDED;
  if (now >= contest.startAt) return ContestStatus.ACTIVE;
  if (contest.registrationEndAt && now >= contest.registrationEndAt) {
    return ContestStatus.SCHEDULED;
  }

  return ContestStatus.PUBLISHED;
}

export function clockStart(
  contest: Pick<ContestEntity, 'startAt' | 'endAt'>,
  registeredAt: Date,
) {
  const start = Math.max(contest.startAt.getTime(), registeredAt.getTime());

  return new Date(Math.min(start, contest.endAt.getTime()));
}

export function participantDeadline(
  contest: Pick<ContestEntity, 'endAt' | 'durationMinutes'>,
  startedAt: Date,
) {
  if (!contest.durationMinutes) return contest.endAt;

  const personal = startedAt.getTime() + contest.durationMinutes * MINUTE;

  return new Date(Math.min(personal, contest.endAt.getTime()));
}
