import { ExecutionJobStatus } from '@/common/constants.common';

const { QUEUED, RUNNING, SUCCEEDED, FAILED, TIMED_OUT, CANCELLED } =
  ExecutionJobStatus;

export const EXECUTION_JOB_TRANSITIONS: Record<
  ExecutionJobStatus,
  readonly ExecutionJobStatus[]
> = {
  [QUEUED]: [RUNNING, SUCCEEDED, FAILED, CANCELLED],
  [RUNNING]: [SUCCEEDED, FAILED, TIMED_OUT, CANCELLED],
  [SUCCEEDED]: [],
  [FAILED]: [],
  [TIMED_OUT]: [],
  [CANCELLED]: [],
};

export const ACTIVE_JOB_STATUSES = Object.values(ExecutionJobStatus).filter(
  (status) => EXECUTION_JOB_TRANSITIONS[status].length > 0,
);

export function canTransitionJob(
  from: ExecutionJobStatus,
  to: ExecutionJobStatus,
) {
  return EXECUTION_JOB_TRANSITIONS[from].includes(to);
}
