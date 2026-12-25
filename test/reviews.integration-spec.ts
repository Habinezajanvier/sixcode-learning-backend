import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  AssessmentStatus,
  ReviewStatus,
  SubmissionStatus,
  TestCaseResultStatus,
} from '@/common/constants.common';
import { ExecutionJobEntity } from '@/database/models/execution.models';
import { ManualReviewEntity } from '@/database/models/grading.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { AssessmentService } from '@/modules/assessment/assessment.service';
import {
  type ExecutionJobMessage,
  MESSAGE_VERSION,
  QUEUES,
} from '@/modules/execution/execution-messages';
import { ExecutionJobsService } from '@/modules/execution-jobs/execution-jobs.service';
import { ReviewsService } from '@/modules/grading/reviews.service';
import { SubmissionsService } from '@/modules/submissions/submissions.service';
import { insert as insertRow, latestDataSource } from './support/database';
import { providerResult } from './support/execution';
import { InMemoryMessageBus } from './support/message-bus';
import { seedModule } from './support/seed';
import {
  executionJobsService,
  reviewsService,
  submissionHistoryService,
  submissionsService,
} from './support/services';

describe('manual review', () => {
  let db: DataSource;
  let bus: InMemoryMessageBus;
  let submissions: SubmissionsService;
  let jobs: ExecutionJobsService;
  let reviews: ReviewsService;
  const assessment = new AssessmentService();
  const ids: Record<string, string> = {};
  let learners = 0;

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const exercise = async (profileId: string) => {
    const exerciseId = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status, assessment_profile_id, max_score)
       VALUES ($1, 'Exercise', 'beginner', 'published', $2, 10)`,
      [ids.module, profileId],
    );
    await insert(
      `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
      [exerciseId, ids.python],
    );
    return exerciseId;
  };

  const execute = async (submissionId: string) => {
    const job = await db
      .getRepository(ExecutionJobEntity)
      .findOneByOrFail({ submissionId });
    const message = bus
      .on(QUEUES.JOBS)
      .find(
        (entry) => entry.jobId === job.id,
      ) as unknown as ExecutionJobMessage;

    await jobs.handleResult({
      version: MESSAGE_VERSION,
      jobId: job.id,
      attempt: job.attempt,
      correlationId: job.correlationId,
      workerId: 'worker',
      type: 'completed',
      finishedAt: new Date().toISOString(),
      runs: message.runs.map((run) => ({
        position: run.position,
        testCaseId: run.testCaseId,
        result: {
          ...providerResult({
            stdout: run.stdin === 'abc' ? 'cba\n' : 'wrong\n',
          }),
          outputTruncated: false,
        },
      })),
    });
  };

  const awaitingReview = async (profileId: string) => {
    const learner = `learner-${++learners}`;
    const { id } = await submissions.create(learner, {
      exerciseId: await exercise(profileId),
      sourceSnapshot: [{ path: 'main.py', content: 'print(input()[::-1])' }],
    });
    if (profileId === ids.checked) await execute(id);
    await db.transaction((manager) => assessment.assess(manager, id));
    await db
      .getRepository(SubmissionEntity)
      .update(id, { status: SubmissionStatus.AWAITING_REVIEW });
    const review = await db
      .getRepository(ManualReviewEntity)
      .findOneByOrFail({ submissionId: id });

    return { submissionId: id, learner, review };
  };

  beforeAll(async () => {
    db = await latestDataSource();
    ids.module = await seedModule(db);
    ids.python = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, entry_point, time_limit, timeout, memory_limit, cpu_limit)
       VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 'main.py', 2000, 10000, 256, 1000)`,
    );
    ids.manual = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, grading_strategy, requires_manual_review, passing_percentage, score_precision, comparison)
       VALUES ('Essay', 'custom', 'manual', true, 50, 1, '{"mode": "exact", "caseSensitive": true}')`,
    );
    ids.checked = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, requires_manual_review, comparison)
       VALUES ('Checked', 'output_match', true, '{"mode": "trimmed", "caseSensitive": true}')`,
    );
    for (const [position, input, expected, hidden] of [
      [0, 'abc', 'cba', false],
      [1, 'secret-in', 'secret-out', true],
    ] as const) {
      await insert(
        `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output, position, is_hidden)
         VALUES ($1, $2, 'output', $3, $4, $5, $6)`,
        [ids.checked, `Test ${position}`, input, expected, position, hidden],
      );
    }
  });

  beforeEach(() => {
    bus = new InMemoryMessageBus();
    submissions = submissionsService(db, bus);
    jobs = executionJobsService(db, bus);
    reviews = reviewsService(db);
  });

  afterAll(async () => {
    await db?.destroy();
  });

  it('opens a review for a manually graded submission and queues it', async () => {
    const { submissionId, learner, review } = await awaitingReview(ids.manual);

    expect(review).toMatchObject({
      status: ReviewStatus.PENDING,
      maxScore: 10,
      awardedScore: null,
    });

    const queue = await reviews.findAll({ page: 1, limit: 100 });
    expect(queue.items.map((item) => item.id)).toContain(review.id);
    expect(
      queue.items.find((item) => item.id === review.id)!.submission,
    ).toMatchObject({ id: submissionId, learnerReference: learner });

    const { assessment: summary } = await submissionHistoryService(db).findOne(
      learner,
      submissionId,
    );
    expect(summary).toMatchObject({
      status: AssessmentStatus.AWAITING_REVIEW,
      score: null,
      message: 'Your submission is waiting for a reviewer',
    });
  });

  it('shows reviewers everything, including hidden tests and the provisional score', async () => {
    const { review } = await awaitingReview(ids.checked);

    const detail = await reviews.findOne(review.id);

    expect(detail.submission.sourceSnapshot).toEqual([
      { path: 'main.py', content: 'print(input()[::-1])' },
    ]);
    expect(detail.assessment).toMatchObject({
      status: AssessmentStatus.AWAITING_REVIEW,
      visibility: 'detailed',
      score: 5,
      passed: false,
    });
    expect(detail.assessment.testCases![1]).toMatchObject({
      title: 'Test 1',
      isHidden: true,
      status: TestCaseResultStatus.FAILED,
      input: 'secret-in',
      expected: 'secret-out',
      actual: { output: 'wrong\n' },
      marksAwarded: 0,
    });
  });

  it('grades the submission with the reviewer score and comments', async () => {
    const { submissionId, learner, review } = await awaitingReview(ids.manual);

    const completed = await reviews.complete(review.id, 'reviewer-1', {
      awardedScore: 7.5,
      comments: '  Clear and correct.  ',
    });

    expect(completed).toMatchObject({
      status: ReviewStatus.COMPLETED,
      reviewerReference: 'reviewer-1',
      awardedScore: 7.5,
      comments: 'Clear and correct.',
    });
    expect(completed.reviewedAt).toBeInstanceOf(Date);
    await expect(
      db.getRepository(SubmissionEntity).findOneByOrFail({ id: submissionId }),
    ).resolves.toMatchObject({
      status: SubmissionStatus.ACCEPTED,
      score: 7.5,
      maxScore: 10,
      passed: true,
      feedback: 'Clear and correct.',
      currentAssessmentResultId: review.assessmentResultId,
    });

    const { assessment: summary } = await submissionHistoryService(db).findOne(
      learner,
      submissionId,
    );
    expect(summary).toMatchObject({
      status: AssessmentStatus.COMPLETED,
      score: 7.5,
      percentage: 75,
      passed: true,
      message: null,
      feedback: 'Clear and correct.',
    });
  });

  it('rejects a submission scored below the passing percentage', async () => {
    const { submissionId, review } = await awaitingReview(ids.manual);

    await reviews.complete(review.id, 'reviewer-1', { awardedScore: 4.9 });

    await expect(
      db.getRepository(SubmissionEntity).findOneByOrFail({ id: submissionId }),
    ).resolves.toMatchObject({
      status: SubmissionStatus.REJECTED,
      passed: false,
      feedback: null,
    });
  });

  it('refuses scores above the maximum or with too many decimals', async () => {
    const { review } = await awaitingReview(ids.manual);

    await expect(
      reviews.complete(review.id, 'reviewer-1', { awardedScore: 10.5 }),
    ).rejects.toThrow(
      new BadRequestException(['awardedScore cannot be more than 10']),
    );
    await expect(
      reviews.complete(review.id, 'reviewer-1', { awardedScore: 7.25 }),
    ).rejects.toThrow(
      new BadRequestException([
        'awardedScore can have at most 1 decimal places',
      ]),
    );
  });

  it('completes a review only once, even when reviewers race', async () => {
    const { review } = await awaitingReview(ids.manual);

    const outcomes = await Promise.allSettled([
      reviews.complete(review.id, 'reviewer-1', { awardedScore: 8 }),
      reviews.complete(review.id, 'reviewer-2', { awardedScore: 3 }),
    ]);

    expect(
      outcomes.filter((outcome) => outcome.status === 'fulfilled'),
    ).toHaveLength(1);
    await expect(
      reviews.complete(review.id, 'reviewer-3', { awardedScore: 1 }),
    ).rejects.toThrow(
      new ConflictException('This review is already completed'),
    );
  });

  it('leaves the review open when the submission is not awaiting review', async () => {
    const { submissionId, review } = await awaitingReview(ids.manual);
    await db
      .getRepository(SubmissionEntity)
      .update(submissionId, { status: SubmissionStatus.ASSESSING });

    await expect(
      reviews.complete(review.id, 'reviewer-1', { awardedScore: 8 }),
    ).rejects.toThrow(
      new ConflictException('The submission is not awaiting review'),
    );
    await expect(
      db.getRepository(ManualReviewEntity).findOneByOrFail({ id: review.id }),
    ).resolves.toMatchObject({ status: ReviewStatus.PENDING });
  });

  describe('cancellation', () => {
    it('grades the submission with its automatic score', async () => {
      const { submissionId, learner, review } = await awaitingReview(
        ids.checked,
      );

      const cancelled = await reviews.cancel(review.id, 'lead-1', {
        reason: 'Automatic score is fine',
      });

      expect(cancelled).toMatchObject({
        status: ReviewStatus.CANCELLED,
        reviewerReference: 'lead-1',
        awardedScore: null,
        comments: 'Automatic score is fine',
      });
      await expect(
        db
          .getRepository(SubmissionEntity)
          .findOneByOrFail({ id: submissionId }),
      ).resolves.toMatchObject({
        status: SubmissionStatus.REJECTED,
        score: 5,
        maxScore: 10,
        passed: false,
        feedback: null,
      });

      const { assessment: summary } = await submissionHistoryService(
        db,
      ).findOne(learner, submissionId);
      expect(summary).toMatchObject({
        status: AssessmentStatus.COMPLETED,
        score: 5,
        passed: false,
        feedback: null,
      });
      expect(JSON.stringify(summary)).not.toContain('Automatic score is fine');
    });

    it('refuses to cancel a purely manual review', async () => {
      const { review } = await awaitingReview(ids.manual);

      await expect(reviews.cancel(review.id, 'lead-1', {})).rejects.toThrow(
        BadRequestException,
      );
      await expect(
        db.getRepository(ManualReviewEntity).findOneByOrFail({ id: review.id }),
      ).resolves.toMatchObject({ status: ReviewStatus.PENDING });
    });

    it('cannot cancel a completed review', async () => {
      const { review } = await awaitingReview(ids.checked);
      await reviews.complete(review.id, 'reviewer-1', { awardedScore: 6 });

      await expect(reviews.cancel(review.id, 'lead-1', {})).rejects.toThrow(
        new ConflictException('This review is already completed'),
      );
    });
  });

  describe('assignment', () => {
    it('lets only the assigned reviewer complete the review', async () => {
      const { review } = await awaitingReview(ids.manual);

      await expect(
        reviews.assign(review.id, { reviewerReference: 'reviewer-1' }),
      ).resolves.toMatchObject({ reviewerReference: 'reviewer-1' });
      const queue = await reviews.findAll({
        page: 1,
        limit: 100,
        reviewerReference: 'reviewer-1',
      });
      expect(queue.items.map((item) => item.id)).toEqual([review.id]);

      await expect(
        reviews.complete(review.id, 'reviewer-2', { awardedScore: 6 }),
      ).rejects.toThrow(
        new ConflictException('This review is assigned to another reviewer'),
      );

      await reviews.assign(review.id, { reviewerReference: 'reviewer-2' });
      await expect(
        reviews.complete(review.id, 'reviewer-2', { awardedScore: 6 }),
      ).resolves.toMatchObject({
        status: ReviewStatus.COMPLETED,
        reviewerReference: 'reviewer-2',
      });
    });

    it('can unassign a review so anyone can take it', async () => {
      const { review } = await awaitingReview(ids.manual);
      await reviews.assign(review.id, { reviewerReference: 'reviewer-1' });

      await expect(
        reviews.assign(review.id, { reviewerReference: null }),
      ).resolves.toMatchObject({ reviewerReference: null });
      await expect(
        reviews.complete(review.id, 'reviewer-3', { awardedScore: 6 }),
      ).resolves.toMatchObject({ reviewerReference: 'reviewer-3' });
    });

    it('cannot reassign a finished review', async () => {
      const { review } = await awaitingReview(ids.manual);
      await reviews.complete(review.id, 'reviewer-1', { awardedScore: 6 });

      await expect(
        reviews.assign(review.id, { reviewerReference: 'reviewer-2' }),
      ).rejects.toThrow(ConflictException);
    });
  });
});
