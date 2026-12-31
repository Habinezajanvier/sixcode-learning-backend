import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Not, Repository } from 'typeorm';

import {
  ContestEventType,
  ContestParticipantStatus,
  ContestStatus,
  ContestSubmissionStatus,
  ContestVisibility,
  EnrollmentStatus,
  LateSubmissionPolicy,
  SubmissionContext,
} from '@/common/constants.common';
import {
  ContestEntity,
  ContestEventEntity,
  ContestExerciseEntity,
  ContestParticipantEntity,
  ContestSubmissionEntity,
} from '@/database/models/contests.models';
import { EnrollmentEntity } from '@/database/models/progress.models';
import { isUniqueViolation } from '@/helpers/database-error.helper';
import { paginate } from '@/helpers/pagination.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import { ExercisesService } from '../exercises/exercises.service';
import { SubmissionHistoryService } from '../submissions/submission-history.service';
import { SubmissionsService } from '../submissions/submissions.service';
import { inviteCodeMatches } from './contest-invites';
import { NOT_COUNTED } from './contest-scoring';
import { COMPETING } from './contest-transitions';
import { displayProfile, type Learner } from './contest-learner';
import {
  clockStart,
  EXERCISES_REVEALED,
  participantDeadline,
  scheduledStatus,
} from './contest-schedule';
import { CreateContestSubmissionDto } from './dto/create-contest-submission.dto';
import { GetContestSubmissionsDto } from './dto/get-contest-submissions.dto';

const OPEN_FOR_REGISTRATION = [
  ContestStatus.PUBLISHED,
  ContestStatus.SCHEDULED,
  ContestStatus.ACTIVE,
];
const ELIGIBLE_ENROLLMENTS = [
  EnrollmentStatus.ACTIVE,
  EnrollmentStatus.COMPLETED,
];

@Injectable()
export class ContestParticipationService {
  constructor(
    @InjectRepository(ContestEntity)
    private readonly contestRepo: Repository<ContestEntity>,

    @InjectRepository(ContestSubmissionEntity)
    private readonly contestSubmissionRepo: Repository<ContestSubmissionEntity>,

    private readonly submissionsService: SubmissionsService,

    private readonly history: SubmissionHistoryService,

    private readonly exercisesService: ExercisesService,
  ) {}

  register(learner: Learner, contestId: string, inviteCode?: string) {
    const learnerReference = learner.id;

    return this.contestRepo.manager.transaction(async (manager) => {
      const contest = await this.lockContest(manager, contestId);
      const existing = await manager.findOneBy(ContestParticipantEntity, {
        contestId,
        learnerReference,
      });

      if (
        !existing &&
        contest.visibility === ContestVisibility.PRIVATE &&
        !inviteCodeMatches(contest.inviteCode, inviteCode)
      ) {
        throw new NotFoundException('Contest not found');
      }

      const now = new Date();

      this.assertRegistrationOpen(contest, now);

      if (existing && COMPETING.includes(existing.status)) {
        return this.updateParticipant(manager, existing, learner);
      }

      if (existing?.status === ContestParticipantStatus.DISQUALIFIED) {
        throw new ForbiddenException('You were disqualified from this contest');
      }

      await this.assertEligible(manager, contest, learnerReference);
      await this.assertCapacity(manager, contest);

      const registeredAt = existing?.registeredAt ?? now;
      const startedAt = clockStart(contest, registeredAt);
      const participant = manager.merge(
        ContestParticipantEntity,
        existing ?? manager.create(ContestParticipantEntity),
        {
          contestId,
          learnerReference,
          ...displayProfile(learner),
          status: ContestParticipantStatus.REGISTERED,
          registeredAt,
          startedAt,
          deadlineAt: participantDeadline(contest, startedAt),
        },
      );

      const saved = await manager.save(participant);

      await this.recordEvent(
        manager,
        contestId,
        ContestEventType.PARTICIPANT_REGISTERED,
        { participantId: saved.id },
      );

      return saved;
    });
  }

  withdraw(learnerReference: string, contestId: string) {
    return this.contestRepo.manager.transaction(async (manager) => {
      const contest = await this.lockContest(manager, contestId);

      if (!OPEN_FOR_REGISTRATION.includes(contest.status)) {
        throw new BadRequestException('This contest can no longer be left');
      }

      const participant = await this.findCompetingParticipant(
        manager,
        contestId,
        learnerReference,
      );

      if (participant.status === ContestParticipantStatus.ACTIVE) {
        throw new ConflictException(
          'You cannot withdraw after submitting to this contest',
        );
      }

      participant.status = ContestParticipantStatus.WITHDRAWN;
      await manager.save(participant);

      await this.recordEvent(
        manager,
        contestId,
        ContestEventType.PARTICIPANT_WITHDRAWN,
        { participantId: participant.id },
      );
    });
  }

  async submit(
    learner: Learner,
    contestId: string,
    dto: CreateContestSubmissionDto,
    idempotencyKey?: string,
  ) {
    const learnerReference = learner.id;
    const replay = (manager: EntityManager) =>
      idempotencyKey
        ? this.findIdempotent(
            manager,
            learnerReference,
            contestId,
            dto,
            idempotencyKey,
          )
        : Promise.resolve(null);

    let created = false;
    const contestSubmission = await this.contestRepo.manager
      .transaction(async (manager) => {
        const existing = await replay(manager);
        if (existing) return existing;

        created = true;
        const contest = await findOneOrFail(
          manager.getRepository(ContestEntity),
          { where: { id: contestId } },
          'Contest',
        );
        const now = new Date();

        if (scheduledStatus(contest, now) !== ContestStatus.ACTIVE) {
          throw new BadRequestException(
            'This contest is not accepting submissions',
          );
        }

        const found = await this.findCompetingParticipant(
          manager,
          contestId,
          learnerReference,
          true,
        );

        const contestExercise = await findOneOrFail(
          manager.getRepository(ContestExerciseEntity),
          { where: { id: dto.contestExerciseId, contestId } },
          'Contest exercise',
        );

        const participant = await this.updateParticipant(
          manager,
          found,
          learner,
          { status: ContestParticipantStatus.ACTIVE },
        );

        const isLate = now > participant.deadlineAt;

        if (
          isLate &&
          contest.lateSubmissionPolicy === LateSubmissionPolicy.REJECT
        ) {
          throw new BadRequestException('Your contest time is over');
        }

        const { attempts, counted } = await this.attempts(
          manager,
          participant.id,
          contestExercise.id,
        );

        if (contest.submissionLimit && counted >= contest.submissionLimit) {
          throw new BadRequestException(
            'You have reached the submission limit for this exercise',
          );
        }

        const submission = await this.submissionsService.submit(
          manager,
          learnerReference,
          contestExercise.exerciseId,
          dto.sourceSnapshot,
          {
            context: SubmissionContext.CONTEST,
            exerciseLanguageId: dto.exerciseLanguageId,
            idempotencyKey,
          },
        );

        const contestSubmission = await manager.save(
          manager.create(ContestSubmissionEntity, {
            contestId,
            contestExerciseId: contestExercise.id,
            contestParticipantId: participant.id,
            submissionId: submission.id,
            attemptNumber: attempts + 1,
            submittedAt: submission.submittedAt,
            isLate,
            status: isLate
              ? ContestSubmissionStatus.UNSCORED
              : ContestSubmissionStatus.PENDING,
          }),
        );

        await this.recordEvent(
          manager,
          contestId,
          ContestEventType.SUBMISSION_RECEIVED,
          {
            participantId: participant.id,
            contestExerciseId: contestExercise.id,
            submissionId: submission.id,
            isLate,
          },
        );

        return contestSubmission;
      })
      .catch(async (error: unknown) => {
        created = false;
        const existing = isUniqueViolation(error)
          ? await replay(this.contestRepo.manager)
          : null;
        if (!existing) throw error;
        return existing;
      });

    if (created) {
      await this.submissionsService.dispatchExecution(
        contestSubmission.submissionId,
      );
    }

    return contestSubmission;
  }

  private async findIdempotent(
    manager: EntityManager,
    learnerReference: string,
    contestId: string,
    dto: CreateContestSubmissionDto,
    idempotencyKey: string,
  ) {
    const contestExercise = await manager.findOneBy(ContestExerciseEntity, {
      id: dto.contestExerciseId,
      contestId,
    });
    if (!contestExercise) return null;

    const submission = await this.submissionsService.findIdempotent(
      manager,
      learnerReference,
      idempotencyKey,
      {
        exerciseId: contestExercise.exerciseId,
        exerciseLanguageId: dto.exerciseLanguageId,
        context: SubmissionContext.CONTEST,
        sourceSnapshot: dto.sourceSnapshot,
      },
    );
    if (!submission) return null;

    const contestSubmission = await manager.findOneBy(ContestSubmissionEntity, {
      submissionId: submission.id,
    });
    if (contestSubmission?.contestExerciseId !== contestExercise.id) {
      throw new ConflictException(
        'This Idempotency-Key was already used for a different submission',
      );
    }

    return contestSubmission;
  }

  async registration(learnerReference: string, contestId: string) {
    const participant = await this.contestRepo.manager.findOneBy(
      ContestParticipantEntity,
      { contestId, learnerReference },
    );

    if (!participant) {
      throw new NotFoundException('You are not registered for this contest');
    }

    return {
      id: participant.id,
      status: participant.status,
      registeredAt: participant.registeredAt,
      startedAt: participant.startedAt,
      deadlineAt: participant.deadlineAt,
      disqualificationReason: participant.disqualificationReason,
      serverTime: new Date(),
    };
  }

  async findExercise(
    learnerReference: string,
    contestId: string,
    contestExerciseId: string,
  ) {
    const manager = this.contestRepo.manager;
    const contest = await manager.findOneBy(ContestEntity, {
      id: contestId,
      status: Not(ContestStatus.DRAFT),
    });

    if (!contest) throw new NotFoundException('Contest not found');

    await this.findCompetingParticipant(manager, contestId, learnerReference);

    if (!EXERCISES_REVEALED.includes(scheduledStatus(contest, new Date()))) {
      throw new ForbiddenException('This contest has not started yet');
    }

    const contestExercise = await findOneOrFail(
      manager.getRepository(ContestExerciseEntity),
      { where: { id: contestExerciseId, contestId } },
      'Contest exercise',
    );

    return {
      id: contestExercise.id,
      position: contestExercise.position,
      maximumScore: contestExercise.maximumScore,
      exercise: await this.exercisesService.findDetail(
        contestExercise.exerciseId,
      ),
    };
  }

  findSubmissions(
    learnerReference: string,
    contestId: string,
    query: GetContestSubmissionsDto,
  ) {
    const qb = this.entries(learnerReference, contestId);

    if (query.contestExerciseId) {
      qb.andWhere('contestSubmission.contestExerciseId = :contestExerciseId', {
        contestExerciseId: query.contestExerciseId,
      });
    }

    return paginate(qb, query, 'submittedAt');
  }

  async findSubmission(
    learnerReference: string,
    contestId: string,
    id: string,
  ) {
    const entry = await this.entries(learnerReference, contestId)
      .andWhere('contestSubmission.id = :id', { id })
      .getOne();

    if (!entry) throw new NotFoundException('Contest submission not found');

    return {
      ...entry,
      submission: await this.history.findOne(
        learnerReference,
        entry.submissionId,
      ),
    };
  }

  private entries(learnerReference: string, contestId: string) {
    return this.contestSubmissionRepo
      .createQueryBuilder('contestSubmission')
      .innerJoin('contestSubmission.contestParticipant', 'participant')
      .innerJoin('contestSubmission.contestExercise', 'contestExercise')
      .innerJoin('contestExercise.exercise', 'exercise')
      .innerJoin('contestSubmission.submission', 'submission')
      .addSelect([
        'contestExercise.id',
        'contestExercise.maximumScore',
        'exercise.id',
        'exercise.title',
        'submission.id',
        'submission.status',
        'submission.score',
        'submission.maxScore',
        'submission.passed',
      ])
      .where('contestSubmission.contestId = :contestId', { contestId })
      .andWhere('participant.learnerReference = :learnerReference', {
        learnerReference,
      });
  }

  private async lockContest(manager: EntityManager, contestId: string) {
    const contest = await manager
      .createQueryBuilder(ContestEntity, 'contest')
      .addSelect('contest.inviteCode')
      .where('contest.id = :contestId', { contestId })
      .andWhere('contest.status <> :draft', { draft: ContestStatus.DRAFT })
      .setLock('pessimistic_write')
      .getOne();

    if (!contest) throw new NotFoundException('Contest not found');

    return contest;
  }

  private async findCompetingParticipant(
    manager: EntityManager,
    contestId: string,
    learnerReference: string,
    lock = false,
  ) {
    const participant = await manager.findOne(ContestParticipantEntity, {
      where: { contestId, learnerReference },
      ...(lock && { lock: { mode: 'pessimistic_write' as const } }),
    });

    if (!participant || !COMPETING.includes(participant.status)) {
      throw new ForbiddenException('You are not registered for this contest');
    }

    return participant;
  }

  private assertRegistrationOpen(contest: ContestEntity, now: Date) {
    const opensAt = contest.registrationStartAt;
    const closesAt = contest.registrationEndAt ?? contest.endAt;

    if (
      !OPEN_FOR_REGISTRATION.includes(contest.status) ||
      (opensAt && now < opensAt) ||
      now >= closesAt
    ) {
      throw new BadRequestException('Registration for this contest is closed');
    }
  }

  private async attempts(
    manager: EntityManager,
    contestParticipantId: string,
    contestExerciseId: string,
  ) {
    const [row] = await manager
      .createQueryBuilder(ContestSubmissionEntity, 'entry')
      .innerJoin('entry.submission', 'submission')
      .select('COUNT(*)::int', 'attempts')
      .addSelect(
        'COUNT(*) FILTER (WHERE NOT (submission.status = ANY(:notCounted)))::int',
        'counted',
      )
      .where('entry.contestParticipantId = :contestParticipantId', {
        contestParticipantId,
      })
      .andWhere('entry.contestExerciseId = :contestExerciseId', {
        contestExerciseId,
      })
      .setParameter('notCounted', NOT_COUNTED)
      .getRawMany<{ attempts: number; counted: number }>();

    return row;
  }

  private async assertEligible(
    manager: EntityManager,
    contest: ContestEntity,
    learnerReference: string,
  ) {
    if (!contest.learningPathId) return;

    const enrolled = await manager.existsBy(EnrollmentEntity, {
      learnerReference,
      learningPathId: contest.learningPathId,
      status: In(ELIGIBLE_ENROLLMENTS),
    });

    if (!enrolled) {
      throw new ForbiddenException(
        'This contest is only open to learners enrolled in its learning path',
      );
    }
  }

  private async assertCapacity(manager: EntityManager, contest: ContestEntity) {
    if (!contest.maxParticipants) return;

    const participants = await manager.countBy(ContestParticipantEntity, {
      contestId: contest.id,
      status: Not(ContestParticipantStatus.WITHDRAWN),
    });

    if (participants >= contest.maxParticipants) {
      throw new ConflictException('This contest is full');
    }
  }

  private recordEvent(
    manager: EntityManager,
    contestId: string,
    eventType: ContestEventType,
    eventData: Record<string, unknown>,
  ) {
    return manager.save(
      manager.create(ContestEventEntity, { contestId, eventType, eventData }),
    );
  }

  private async updateParticipant(
    manager: EntityManager,
    participant: ContestParticipantEntity,
    learner: Learner,
    changes: Partial<ContestParticipantEntity> = {},
  ) {
    const next: Partial<ContestParticipantEntity> = {
      ...displayProfile(learner),
      ...changes,
    };
    const changed = (
      Object.keys(next) as (keyof ContestParticipantEntity)[]
    ).some((key) => participant[key] !== next[key]);

    if (!changed) return participant;

    manager.merge(ContestParticipantEntity, participant, next);
    return manager.save(participant);
  }
}
