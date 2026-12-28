import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';

import {
  AssessmentType,
  ExerciseVisibility,
  PublicationStatus,
  SubmissionContext,
  SubmissionStatus,
} from '@/common/constants.common';
import type { AssessmentSnapshot } from '@/database/models/assessment.models';
import type { ExecutionSettings } from '@/database/models/execution.models';
import {
  ExerciseEntity,
  ExerciseLanguageEntity,
} from '@/database/models/exercises.models';
import {
  SourceFile,
  SubmissionEntity,
} from '@/database/models/submissions.models';
import { isUniqueViolation } from '@/helpers/database-error.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import {
  isAutomatedAssessment,
  resolveAssessmentSettings,
} from '../assessment-profiles/assessment-rules';
import {
  functionHarnessErrors,
  withFunctionHarness,
} from '../assessment/function-harness';
import { AssessmentProfilesService } from '../assessment-profiles/assessment-profiles.service';
import { ExecutionJobsService } from '../execution-jobs/execution-jobs.service';
import { resolveExecutionSettings } from '../execution-profiles/execution-settings';
import { executionRequestErrors } from '../execution/execution-request';
import { ProgressService } from '../progress/progress.service';
import { CreateSubmissionDto } from './dto/create-submission.dto';
import { SubmissionHistoryService } from './submission-history.service';
import {
  type SubmissionOutcome,
  transitionSubmission,
} from './submission-lifecycle';
import {
  SUBMISSION_SETTINGS,
  type SubmissionSettings,
} from './submissions.config';

const ACTIVE_SUBMISSION_STATUSES = [
  SubmissionStatus.PENDING,
  SubmissionStatus.QUEUED,
  SubmissionStatus.RUNNING,
];

const LOCK_LEARNER_SUBMISSIONS = `SELECT pg_advisory_xact_lock(hashtextextended('submissions:' || $1, 0))`;

export interface SubmitOptions {
  context: SubmissionContext;
  exerciseLanguageId?: string;
  idempotencyKey?: string;
}

export interface SubmissionRequest {
  exerciseId: string;
  exerciseLanguageId?: string;
  context: SubmissionContext;
  sourceSnapshot: SourceFile[];
}

@Injectable()
export class SubmissionsService {
  constructor(
    @InjectRepository(SubmissionEntity)
    private readonly submissionRepo: Repository<SubmissionEntity>,

    @InjectRepository(ExerciseEntity)
    private readonly exerciseRepo: Repository<ExerciseEntity>,

    private readonly progressService: ProgressService,

    private readonly assessmentProfilesService: AssessmentProfilesService,

    private readonly executionJobs: ExecutionJobsService,

    private readonly history: SubmissionHistoryService,

    @Inject(SUBMISSION_SETTINGS)
    private readonly settings: SubmissionSettings,
  ) {}

  async create(
    learnerReference: string,
    dto: CreateSubmissionDto,
    idempotencyKey?: string,
  ) {
    const exercise = await findOneOrFail(
      this.exerciseRepo,
      { where: { id: dto.exerciseId } },
      'Exercise',
    );

    if (
      exercise.status !== PublicationStatus.PUBLISHED ||
      exercise.visibility !== ExerciseVisibility.PUBLIC
    ) {
      throw new BadRequestException(
        'This exercise is not open for submissions',
      );
    }

    const request: SubmissionRequest = {
      exerciseId: exercise.id,
      exerciseLanguageId: dto.exerciseLanguageId,
      context: SubmissionContext.PRACTICE,
      sourceSnapshot: dto.sourceSnapshot,
    };
    const replay = (manager: EntityManager) =>
      idempotencyKey
        ? this.findIdempotent(
            manager,
            learnerReference,
            idempotencyKey,
            request,
          )
        : Promise.resolve(null);

    let created = false;
    const submission = await this.submissionRepo.manager
      .transaction(async (manager) => {
        const existing = await replay(manager);
        if (existing) return existing;

        created = true;
        return this.submit(
          manager,
          learnerReference,
          exercise.id,
          dto.sourceSnapshot,
          {
            context: SubmissionContext.PRACTICE,
            exerciseLanguageId: dto.exerciseLanguageId,
            idempotencyKey,
          },
        );
      })
      .catch(async (error: unknown) => {
        created = false;
        const existing = isUniqueViolation(error)
          ? await replay(this.submissionRepo.manager)
          : null;
        if (!existing) throw error;
        return existing;
      });

    if (created) await this.executionJobs.dispatchPending(submission.id);

    return this.history.findOne(learnerReference, submission.id);
  }

  async findIdempotent(
    manager: EntityManager,
    learnerReference: string,
    idempotencyKey: string,
    request: SubmissionRequest,
  ) {
    const existing = await manager.findOne(SubmissionEntity, {
      where: { learnerReference, idempotencyKey },
      select: {
        id: true,
        exerciseId: true,
        context: true,
        sourceSnapshot: true,
        executionProfileId: true,
      },
    });
    if (!existing) return null;

    if (
      existing.exerciseId !== request.exerciseId ||
      existing.context !== request.context ||
      fingerprint(existing.sourceSnapshot) !==
        fingerprint(request.sourceSnapshot) ||
      (await this.languageProfileId(manager, request)) !==
        existing.executionProfileId
    ) {
      throw new ConflictException(
        'This Idempotency-Key was already used for a different submission',
      );
    }

    return existing;
  }

  async submit(
    manager: EntityManager,
    learnerReference: string,
    exerciseId: string,
    sourceSnapshot: SourceFile[],
    options: SubmitOptions,
  ) {
    const exercise = await manager.findOneBy(ExerciseEntity, {
      id: exerciseId,
    });

    if (!exercise) throw new NotFoundException('Exercise not found');
    if (!exercise.assessmentProfileId) {
      throw new BadRequestException(
        'This exercise is not assessed, so it does not accept submissions',
      );
    }

    const language = await this.findLanguage(
      manager,
      exerciseId,
      options.exerciseLanguageId,
    );
    const assessmentVersion =
      await this.assessmentProfilesService.currentVersion(
        manager,
        exercise.assessmentProfileId,
      );
    const executionSettings = resolveExecutionSettings(
      language.executionProfile,
      exercise,
    );
    const problems = [
      ...executionRequestErrors(executionSettings, sourceSnapshot),
      ...assessmentProblems(
        assessmentVersion.snapshot,
        executionSettings,
        sourceSnapshot,
      ),
    ];

    if (problems.length) throw new BadRequestException(problems);

    await this.reserveSlot(manager, learnerReference);

    const attemptNumber = await this.progressService.recordExerciseAttempt(
      manager,
      learnerReference,
      exerciseId,
    );

    const submission = await manager.save(
      manager.create(SubmissionEntity, {
        learnerReference,
        exerciseId,
        context: options.context,
        idempotencyKey: options.idempotencyKey ?? null,
        attemptNumber,
        sourceSnapshot,
        executionProfileId: language.executionProfileId,
        executionSettings,
        assessmentProfileVersionId: assessmentVersion.id,
        assessmentSettings: resolveAssessmentSettings(
          assessmentVersion.snapshot.rules,
          exercise.assessmentOverrides,
          exercise.maxScore,
        ),
        maxScore: exercise.maxScore,
      }),
    );

    await this.executionJobs.enqueue(manager, submission);

    return submission;
  }

  async cancel(learnerReference: string, id: string) {
    const jobIds = await this.submissionRepo.manager.transaction(
      async (manager) => {
        const submission = await manager.findOne(SubmissionEntity, {
          where: { id, learnerReference },
          select: { id: true, status: true },
          lock: { mode: 'pessimistic_write' },
        });
        if (!submission) throw new NotFoundException('Submission not found');

        if (
          !(await transitionSubmission(manager, id, SubmissionStatus.CANCELLED))
        ) {
          throw new ConflictException(
            `A ${submission.status} submission can no longer be cancelled`,
          );
        }
        return this.executionJobs.cancelActive(manager, id);
      },
    );
    await this.executionJobs.announceCancellations(jobIds);

    return { id, status: SubmissionStatus.CANCELLED };
  }

  dispatchExecution(submissionId: string) {
    return this.executionJobs.dispatchPending(submissionId);
  }

  transition(
    manager: EntityManager,
    id: string,
    status: SubmissionStatus,
    outcome: SubmissionOutcome = {},
  ) {
    return transitionSubmission(manager, id, status, outcome);
  }

  private async reserveSlot(manager: EntityManager, learnerReference: string) {
    await manager.query(LOCK_LEARNER_SUBMISSIONS, [learnerReference]);

    const active = await manager.count(SubmissionEntity, {
      where: { learnerReference, status: In(ACTIVE_SUBMISSION_STATUSES) },
    });
    if (active >= this.settings.maxActivePerLearner) {
      throw new HttpException(
        `You already have ${active} submissions running. Wait for one to finish before submitting again`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async languageProfileId(
    manager: EntityManager,
    { exerciseId, exerciseLanguageId }: SubmissionRequest,
  ) {
    const language = await manager.findOne(ExerciseLanguageEntity, {
      where: exerciseLanguageId
        ? { id: exerciseLanguageId, exerciseId }
        : { exerciseId, isDefault: true },
      select: { id: true, executionProfileId: true },
    });

    return language?.executionProfileId ?? null;
  }

  private async findLanguage(
    manager: EntityManager,
    exerciseId: string,
    exerciseLanguageId?: string,
  ) {
    const language = await manager.findOne(ExerciseLanguageEntity, {
      where: exerciseLanguageId
        ? { id: exerciseLanguageId, exerciseId }
        : { exerciseId, isDefault: true },
      relations: { executionProfile: true },
    });

    if (!language) {
      throw new BadRequestException(
        exerciseLanguageId
          ? 'This language is not available for the exercise'
          : 'This exercise has no language to run submissions in',
      );
    }

    return language;
  }
}

function assessmentProblems(
  snapshot: AssessmentSnapshot,
  settings: ExecutionSettings,
  files: SourceFile[],
): string[] {
  const { assessmentType } = snapshot.rules;
  if (isAutomatedAssessment(assessmentType) && !snapshot.testCases.length) {
    return ['This exercise has no test cases yet'];
  }
  if (assessmentType !== AssessmentType.FUNCTION) return [];

  const harnessErrors = functionHarnessErrors(settings, files);
  if (harnessErrors.length) return harnessErrors;

  const program = withFunctionHarness(settings, files);
  return executionRequestErrors(program.settings, program.files);
}

function fingerprint(files: SourceFile[]) {
  return JSON.stringify(files.map(({ path, content }) => [path, content]));
}
