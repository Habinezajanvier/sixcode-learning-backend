import type { EntityManager } from 'typeorm';

import { SubmissionStatus } from '@/common/constants.common';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { syncContestEntry } from '../contests/contest-entries';

const {
  PENDING,
  QUEUED,
  RUNNING,
  EXECUTED,
  ASSESSING,
  AWAITING_REVIEW,
  ACCEPTED,
  REJECTED,
  FAILED,
  CANCELLED,
} = SubmissionStatus;

export const SUBMISSION_TRANSITIONS: Record<
  SubmissionStatus,
  readonly SubmissionStatus[]
> = {
  [PENDING]: [QUEUED, FAILED, CANCELLED],
  [QUEUED]: [RUNNING, FAILED, CANCELLED],
  [RUNNING]: [EXECUTED, QUEUED, FAILED, CANCELLED],
  [EXECUTED]: [ASSESSING, FAILED],
  [ASSESSING]: [ACCEPTED, REJECTED, AWAITING_REVIEW, QUEUED, FAILED],
  [AWAITING_REVIEW]: [ACCEPTED, REJECTED],
  [ACCEPTED]: [],
  [REJECTED]: [],
  [FAILED]: [QUEUED],
  [CANCELLED]: [],
};

export const COMPLETED_STATUSES: readonly SubmissionStatus[] = [
  ACCEPTED,
  REJECTED,
  FAILED,
  CANCELLED,
];

export function canTransition(from: SubmissionStatus, to: SubmissionStatus) {
  return SUBMISSION_TRANSITIONS[from].includes(to);
}

export function statusesLeadingTo(to: SubmissionStatus): SubmissionStatus[] {
  return Object.values(SubmissionStatus).filter((from) =>
    canTransition(from, to),
  );
}

export type SubmissionOutcome = Partial<
  Pick<
    SubmissionEntity,
    | 'score'
    | 'maxScore'
    | 'passed'
    | 'feedback'
    | 'failureReason'
    | 'currentAssessmentResultId'
  >
>;

export async function transitionSubmission(
  manager: EntityManager,
  id: string,
  status: SubmissionStatus,
  outcome: SubmissionOutcome = {},
) {
  const result = await manager
    .createQueryBuilder()
    .update(SubmissionEntity)
    .set({
      ...outcome,
      status,
      completedAt: COMPLETED_STATUSES.includes(status) ? () => 'now()' : null,
    })
    .where('id = :id', { id })
    .andWhere('status IN (:...from)', { from: statusesLeadingTo(status) })
    .execute();
  const changed = result.affected === 1;

  if (changed) await syncContestEntry(manager, id);

  return changed;
}
