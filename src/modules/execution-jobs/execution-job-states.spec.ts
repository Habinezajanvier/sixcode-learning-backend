import { ExecutionJobStatus } from '@/common/constants.common';
import {
  ACTIVE_JOB_STATUSES,
  canTransitionJob,
  EXECUTION_JOB_TRANSITIONS,
} from './execution-job-states';

const { QUEUED, RUNNING, SUCCEEDED, FAILED, TIMED_OUT, CANCELLED } =
  ExecutionJobStatus;
const FINISHED = [SUCCEEDED, FAILED, TIMED_OUT, CANCELLED];

describe('execution job states', () => {
  it('defines transitions for every status', () => {
    expect(Object.keys(EXECUTION_JOB_TRANSITIONS).sort()).toEqual(
      Object.values(ExecutionJobStatus).sort(),
    );
  });

  it('treats queued and running jobs as active', () => {
    expect(ACTIVE_JOB_STATUSES).toEqual([QUEUED, RUNNING]);
  });

  it('starts a queued job', () => {
    expect(canTransitionJob(QUEUED, RUNNING)).toBe(true);
  });

  it('does not start a job twice', () => {
    expect(canTransitionJob(RUNNING, RUNNING)).toBe(false);
  });

  it.each([QUEUED, RUNNING])(
    'lets a %s job succeed, fail or be cancelled',
    (from) => {
      for (const to of [SUCCEEDED, FAILED, CANCELLED]) {
        expect(canTransitionJob(from, to)).toBe(true);
      }
    },
  );

  it('times out only a running job whose lease expired', () => {
    expect(canTransitionJob(RUNNING, TIMED_OUT)).toBe(true);
    expect(canTransitionJob(QUEUED, TIMED_OUT)).toBe(false);
  });

  it('never goes back to queued: a retry is a new job', () => {
    for (const from of Object.values(ExecutionJobStatus)) {
      expect(canTransitionJob(from, QUEUED)).toBe(false);
    }
  });

  it.each(FINISHED)('never leaves a %s job', (from) => {
    expect(EXECUTION_JOB_TRANSITIONS[from]).toEqual([]);
  });
});
