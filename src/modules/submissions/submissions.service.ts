import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';

import { PublicationStatus } from '@/common/constants.common';
import { ExerciseEntity } from '@/database/models/exercises.models';
import {
  SourceFile,
  SubmissionEntity,
} from '@/database/models/submissions.models';
import { paginate } from '@/helpers/pagination.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import { ProgressService } from '../progress/progress.service';
import { CreateSubmissionDto } from './dto/create-submission.dto';
import { GetSubmissionsDto } from './dto/get-submissions.dto';

@Injectable()
export class SubmissionsService {
  constructor(
    @InjectRepository(SubmissionEntity)
    private readonly submissionRepo: Repository<SubmissionEntity>,

    @InjectRepository(ExerciseEntity)
    private readonly exerciseRepo: Repository<ExerciseEntity>,

    private readonly progressService: ProgressService,
  ) {}

  async create(learnerReference: string, dto: CreateSubmissionDto) {
    const exercise = await findOneOrFail(
      this.exerciseRepo,
      { where: { id: dto.exerciseId } },
      'Exercise',
    );

    if (exercise.status !== PublicationStatus.PUBLISHED) {
      throw new BadRequestException(
        'This exercise is not open for submissions',
      );
    }

    return this.submissionRepo.manager.transaction((manager) =>
      this.submit(manager, learnerReference, exercise.id, dto.sourceSnapshot),
    );
  }

  async submit(
    manager: EntityManager,
    learnerReference: string,
    exerciseId: string,
    sourceSnapshot: SourceFile[],
  ) {
    const submission = await manager.save(
      manager.create(SubmissionEntity, {
        learnerReference,
        exerciseId,
        sourceSnapshot,
      }),
    );

    await this.progressService.recordExerciseAttempt(
      manager,
      learnerReference,
      exerciseId,
    );

    return submission;
  }

  findAll(learnerReference: string, query: GetSubmissionsDto) {
    const qb = this.submissionRepo
      .createQueryBuilder('submission')
      .select([
        'submission.id',
        'submission.exerciseId',
        'submission.status',
        'submission.submittedAt',
        'submission.createdAt',
        'submission.updatedAt',
      ])
      .where('submission.learnerReference = :learnerReference', {
        learnerReference,
      });

    if (query.exerciseId) {
      qb.andWhere('submission.exerciseId = :exerciseId', {
        exerciseId: query.exerciseId,
      });
    }
    if (query.status) {
      qb.andWhere('submission.status = :status', { status: query.status });
    }

    return paginate(qb, query, 'submittedAt');
  }

  findOne(learnerReference: string, id: string) {
    return findOneOrFail(
      this.submissionRepo,
      {
        where: { id, learnerReference },
        relations: {
          executionJobs: { result: true },
          assessmentResults: true,
        },
        order: {
          executionJobs: { createdAt: 'DESC' },
          assessmentResults: { createdAt: 'DESC' },
        },
      },
      'Submission',
    );
  }
}
