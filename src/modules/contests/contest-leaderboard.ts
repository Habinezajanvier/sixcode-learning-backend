import {
  ContestStatus,
  LeaderboardVisibility,
} from '@/common/constants.common';
import type { ContestEntity } from '@/database/models/contests.models';
import { scheduledStatus } from './contest-schedule';

export enum LeaderboardScope {
  STAFF = 'staff',
  FULL = 'full',
  OWN = 'own',
}

const OVER = [ContestStatus.ENDED, ContestStatus.FINALIZED];

export function leaderboardScope(
  contest: Pick<
    ContestEntity,
    | 'status'
    | 'startAt'
    | 'endAt'
    | 'registrationEndAt'
    | 'leaderboardVisibility'
  >,
  staff: boolean,
  now: Date,
) {
  if (staff) return LeaderboardScope.STAFF;

  switch (contest.leaderboardVisibility) {
    case LeaderboardVisibility.LIVE:
      return LeaderboardScope.FULL;
    case LeaderboardVisibility.AFTER_END:
      return OVER.includes(scheduledStatus(contest, now))
        ? LeaderboardScope.FULL
        : LeaderboardScope.OWN;
    default:
      return LeaderboardScope.OWN;
  }
}
