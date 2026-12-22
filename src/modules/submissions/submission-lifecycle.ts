import { SubmissionStatus } from '@/common/constants.common';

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
  [ASSESSING]: [ACCEPTED, REJECTED, AWAITING_REVIEW, FAILED],
  [AWAITING_REVIEW]: [ACCEPTED, REJECTED],
  [ACCEPTED]: [ASSESSING],
  [REJECTED]: [ASSESSING],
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
