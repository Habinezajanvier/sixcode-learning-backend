import { SubmissionStatus } from '@/common/constants.common';
import {
  canTransition,
  statusesLeadingTo,
  SUBMISSION_TRANSITIONS,
} from './submission-lifecycle';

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

describe('submission lifecycle', () => {
  it('defines transitions for every status', () => {
    expect(Object.keys(SUBMISSION_TRANSITIONS).sort()).toEqual(
      Object.values(SubmissionStatus).sort(),
    );
  });

  it.each([
    [PENDING, QUEUED],
    [QUEUED, RUNNING],
    [RUNNING, EXECUTED],
    [EXECUTED, ASSESSING],
    [ASSESSING, ACCEPTED],
    [ASSESSING, REJECTED],
    [ASSESSING, AWAITING_REVIEW],
    [AWAITING_REVIEW, ACCEPTED],
    [AWAITING_REVIEW, REJECTED],
  ])('follows the happy path from %s to %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it('lets a running submission be queued again for a retry', () => {
    expect(canTransition(RUNNING, QUEUED)).toBe(true);
  });

  it('lets an infrastructure failure be queued again', () => {
    expect(canTransition(FAILED, QUEUED)).toBe(true);
  });

  it('lets an assessment hit by a platform error run again', () => {
    expect(canTransition(ASSESSING, QUEUED)).toBe(true);
  });

  it('never re-grades a graded submission', () => {
    expect(SUBMISSION_TRANSITIONS[ACCEPTED]).toEqual([]);
    expect(SUBMISSION_TRANSITIONS[REJECTED]).toEqual([]);
  });

  it.each([
    [PENDING, ACCEPTED],
    [QUEUED, EXECUTED],
    [EXECUTED, ACCEPTED],
    [ACCEPTED, REJECTED],
    [AWAITING_REVIEW, FAILED],
    [ASSESSING, CANCELLED],
    [CANCELLED, QUEUED],
  ])('rejects %s to %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('never leaves a cancelled submission', () => {
    expect(SUBMISSION_TRANSITIONS[CANCELLED]).toEqual([]);
  });

  it('lists the statuses that may lead to a status', () => {
    expect(statusesLeadingTo(QUEUED)).toEqual([
      PENDING,
      RUNNING,
      ASSESSING,
      FAILED,
    ]);
    expect(statusesLeadingTo(PENDING)).toEqual([]);
  });
});
