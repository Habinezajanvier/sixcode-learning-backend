import {
  ContestParticipantStatus,
  ContestStatus,
} from '@/common/constants.common';
import type { ContestEntity } from '@/database/models/contests.models';
import { SCHEDULED_STATUSES } from './contest-schedule';

type Timing = Pick<ContestEntity, 'status' | 'startAt'>;

const DELETABLE = [ContestStatus.DRAFT, ContestStatus.CANCELLED];
const BEFORE_START = [ContestStatus.PUBLISHED, ContestStatus.SCHEDULED];
const INVITES_ROTATABLE = [ContestStatus.DRAFT, ...SCHEDULED_STATUSES];
const CLOSED = [ContestStatus.FINALIZED, ContestStatus.CANCELLED];

export const COMPETING = [
  ContestParticipantStatus.REGISTERED,
  ContestParticipantStatus.ACTIVE,
];

export function canUnpublish(contest: Timing, now: Date) {
  return BEFORE_START.includes(contest.status) && now < contest.startAt;
}

export function canCancel(contest: Timing, now: Date) {
  return contest.status === ContestStatus.DRAFT || canUnpublish(contest, now);
}

export function canDelete(status: ContestStatus) {
  return DELETABLE.includes(status);
}

export function canRotateInvite(status: ContestStatus) {
  return INVITES_ROTATABLE.includes(status);
}

export function participantsLocked(status: ContestStatus) {
  return CLOSED.includes(status);
}

export function canDisqualify(status: ContestParticipantStatus) {
  return COMPETING.includes(status);
}

export function reinstatedStatus(submitted: boolean) {
  return submitted
    ? ContestParticipantStatus.ACTIVE
    : ContestParticipantStatus.REGISTERED;
}
