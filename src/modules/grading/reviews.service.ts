import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';

import { ReviewStatus, SubmissionStatus } from '@/common/constants.common';
import { AssessmentResultEntity } from '@/database/models/assessment.models';
import { ManualReviewEntity } from '@/database/models/grading.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { paginate } from '@/helpers/pagination.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import { AssessmentService } from '../assessment/assessment.service';
import {
  type GradedSubmission,
  SubmissionLifecycleService,
} from '../submission-lifecycle/submission-lifecycle.service';
import { AssignReviewDto } from './dto/assign-review.dto';
import { CancelReviewDto } from './dto/cancel-review.dto';
import { CompleteReviewDto } from './dto/complete-review.dto';
import { GetReviewsDto } from './dto/get-reviews.dto';
import { isPassing, roundScore, scorePercentage } from './score';

const SUBMISSION_FIELDS = [
  'submission.id',
  'submission.exerciseId',
  'submission.learnerReference',
  'submission.context',
  'submission.attemptNumber',
  'submission.status',
  'submission.submittedAt',
];

@Injectable()
export class ReviewsService {
  constructor(
    @InjectRepository(ManualReviewEntity)
    private readonly reviewRepo: Repository<ManualReviewEntity>,

    private readonly assessmentService: AssessmentService,

    private readonly lifecycle: SubmissionLifecycleService,
  ) {}

  findAll(query: GetReviewsDto) {
    const qb = this.reviewRepo
      .createQueryBuilder('review')
      .innerJoin('review.submission', 'submission')
      .addSelect(SUBMISSION_FIELDS)
      .where('review.status = :status', {
        status: query.status ?? ReviewStatus.PENDING,
      })
      .orderBy('review.createdAt', 'ASC');

    if (query.reviewerReference) {
      qb.andWhere('review.reviewerReference = :reviewerReference', {
        reviewerReference: query.reviewerReference,
      });
    }
    if (query.exerciseId) {
      qb.andWhere('submission.exerciseId = :exerciseId', {
        exerciseId: query.exerciseId,
      });
    }

    return paginate(qb, query);
  }

  async findOne(id: string) {
    const review = await this.reviewRepo
      .createQueryBuilder('review')
      .innerJoin('review.submission', 'submission')
      .addSelect([...SUBMISSION_FIELDS, 'submission.sourceSnapshot'])
      .leftJoin('submission.executionProfile', 'profile')
      .addSelect(['profile.id', 'profile.language', 'profile.languageVersion'])
      .where('review.id = :id', { id })
      .getOne();

    if (!review) throw new NotFoundException('Review not found');

    return {
      ...review,
      assessment: await this.assessmentService.reviewerView(
        this.reviewRepo.manager,
        review.assessmentResultId,
      ),
    };
  }

  complete(id: string, reviewerReference: string, dto: CompleteReviewDto) {
    return this.withPendingReview(id, async (manager, review, graded) => {
      if (
        review.reviewerReference &&
        review.reviewerReference !== reviewerReference
      ) {
        throw new ConflictException(
          'This review is assigned to another reviewer',
        );
      }

      const submission = await this.awaitingSubmission(manager, review);
      const settings = submission.assessmentSettings!;
      this.assertScore(dto.awardedScore, review.maxScore, settings);

      const percentage = scorePercentage(dto.awardedScore, review.maxScore);
      const passed = isPassing(percentage, settings.passingPercentage);
      const comments = dto.comments?.trim() || null;

      graded.push(submission);
      await this.grade(manager, review, submission, {
        score: dto.awardedScore,
        passed,
        feedback: comments,
      });

      return manager.save(
        manager.merge(ManualReviewEntity, review, {
          status: ReviewStatus.COMPLETED,
          reviewerReference,
          awardedScore: dto.awardedScore,
          comments,
          reviewedAt: new Date(),
        }),
      );
    });
  }

  cancel(id: string, cancelledBy: string, dto: CancelReviewDto) {
    return this.withPendingReview(id, async (manager, review, graded) => {
      const result = await manager.findOneByOrFail(AssessmentResultEntity, {
        id: review.assessmentResultId,
      });
      if (result.score === null || result.passed === null) {
        throw new BadRequestException(
          'A manually graded submission has no automatic score to fall back on, so its review can only be reassigned',
        );
      }

      const submission = await this.awaitingSubmission(manager, review);
      graded.push(submission);
      await this.grade(manager, review, submission, {
        score: result.score,
        passed: result.passed,
        feedback: null,
      });

      return manager.save(
        manager.merge(ManualReviewEntity, review, {
          status: ReviewStatus.CANCELLED,
          reviewerReference: cancelledBy,
          comments: dto.reason?.trim() || null,
          reviewedAt: new Date(),
        }),
      );
    });
  }

  assign(id: string, dto: AssignReviewDto) {
    return this.withPendingReview(id, (manager, review) =>
      manager.save(
        manager.merge(ManualReviewEntity, review, {
          reviewerReference: dto.reviewerReference?.trim() || null,
        }),
      ),
    );
  }

  private async withPendingReview<T>(
    id: string,
    work: (
      manager: EntityManager,
      review: ManualReviewEntity,
      graded: GradedSubmission[],
    ) => Promise<T>,
  ) {
    const graded: GradedSubmission[] = [];
    const outcome = await this.reviewRepo.manager.transaction(
      async (manager) => {
        const review = await findOneOrFail(
          manager.getRepository(ManualReviewEntity),
          { where: { id }, lock: { mode: 'pessimistic_write' } },
          'Review',
        );
        if (review.status !== ReviewStatus.PENDING) {
          throw new ConflictException(
            `This review is already ${review.status}`,
          );
        }

        return work(manager, review, graded);
      },
    );

    for (const submission of graded) {
      await this.lifecycle.refreshProgress(submission);
    }

    return outcome;
  }

  private async awaitingSubmission(
    manager: EntityManager,
    review: ManualReviewEntity,
  ) {
    const submission = await manager.findOneOrFail(SubmissionEntity, {
      where: { id: review.submissionId },
      select: {
        id: true,
        status: true,
        learnerReference: true,
        exerciseId: true,
        assessmentSettings: true,
      },
      lock: { mode: 'pessimistic_write' },
    });
    if (submission.status !== SubmissionStatus.AWAITING_REVIEW) {
      throw new ConflictException('The submission is not awaiting review');
    }

    return submission;
  }

  private async grade(
    manager: EntityManager,
    review: ManualReviewEntity,
    submission: GradedSubmission,
    outcome: { score: number; passed: boolean; feedback: string | null },
  ) {
    await this.lifecycle.recordGrade(manager, submission, {
      ...outcome,
      maxScore: review.maxScore,
      assessmentResultId: review.assessmentResultId,
    });
  }

  private assertScore(
    score: number,
    maxScore: number,
    settings: NonNullable<SubmissionEntity['assessmentSettings']>,
  ) {
    const errors: string[] = [];

    if (score > maxScore) {
      errors.push(`awardedScore cannot be more than ${maxScore}`);
    }
    if (roundScore(score, settings) !== score) {
      errors.push(
        `awardedScore can have at most ${settings.scorePrecision} decimal places`,
      );
    }

    if (errors.length) throw new BadRequestException(errors);
  }
}
