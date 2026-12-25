import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';

import {
  ContestEventType,
  ContestParticipantStatus,
  ContestStatus,
  ContestVisibility,
  Permission,
} from '@/common/constants.common';
import { PaginationDto } from '@/common/pagination.dto';
import {
  ContestEntity,
  ContestEventEntity,
  ContestExerciseEntity,
  ContestParticipantEntity,
  ContestResultEntity,
  ContestSubmissionEntity,
} from '@/database/models/contests.models';
import { LearningPathEntity } from '@/database/models/learning-paths.models';
import { paginate } from '@/helpers/pagination.helper';
import { hasPermission } from '@/helpers/permission.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import type { AuthUser } from '@/types/auth';
import { COMPLETED_STATUSES } from '../submissions/submission-lifecycle';
import { generateInviteCode } from './contest-invites';
import {
  type PublishableExercise,
  publicationErrors,
} from './contest-publication';
import {
  SCHEDULED_STATUSES,
  scheduledStatus,
  scheduleErrors,
} from './contest-schedule';
import {
  finalizeContestResults,
  lockContestScores,
  rankContest,
} from './contest-scoring';
import { CancelContestDto } from './dto/cancel-contest.dto';
import {
  CreateContestExerciseDto,
  UpdateContestExerciseDto,
} from './dto/contest-exercise.dto';
import { CreateContestDto } from './dto/create-contest.dto';
import { DisqualifyParticipantDto } from './dto/disqualify-participant.dto';
import {
  GetContestParticipantsDto,
  GetContestsDto,
} from './dto/get-contests.dto';
import { UpdateContestDto } from './dto/update-contest.dto';

const DELETABLE_STATUSES = [ContestStatus.DRAFT, ContestStatus.CANCELLED];
const BEFORE_START = [ContestStatus.PUBLISHED, ContestStatus.SCHEDULED];
const INVITES_ROTATABLE = [ContestStatus.DRAFT, ...SCHEDULED_STATUSES];
const CLOSED = [ContestStatus.FINALIZED, ContestStatus.CANCELLED];
const COMPETING = [
  ContestParticipantStatus.REGISTERED,
  ContestParticipantStatus.ACTIVE,
];
const ADVANCE_SCHEDULES = `
  WITH "due" AS (
    SELECT "id", "status" AS "from",
      CASE
        WHEN "end_at" <= $1 THEN '${ContestStatus.ENDED}'
        WHEN "start_at" <= $1 THEN '${ContestStatus.ACTIVE}'
        WHEN "registration_end_at" <= $1 THEN '${ContestStatus.SCHEDULED}'
        ELSE '${ContestStatus.PUBLISHED}'
      END AS "to"
    FROM "contests"
    WHERE "status" = ANY($2)
    FOR UPDATE
  )
  UPDATE "contests" AS "contest" SET "status" = "due"."to", "updated_at" = now()
  FROM "due"
  WHERE "contest"."id" = "due"."id" AND "due"."to" <> "due"."from"
  RETURNING "contest"."id", "due"."from", "due"."to"`;
const FINALIZE_ENDED = `
  UPDATE "contests" AS "contest" SET "status" = '${ContestStatus.FINALIZED}', "updated_at" = now()
  WHERE "contest"."status" = '${ContestStatus.ENDED}'
    AND NOT EXISTS (
      SELECT 1 FROM "contest_submissions" AS "entry"
      INNER JOIN "submissions" AS "submission" ON "submission"."id" = "entry"."submission_id"
      WHERE "entry"."contest_id" = "contest"."id"
        AND NOT ("submission"."status" = ANY($1))
    )
  RETURNING "contest"."id"`;
const LISTED = Object.values(ContestStatus).filter(
  (status) => status !== ContestStatus.DRAFT,
);
const EXERCISES_REVEALED = [
  ContestStatus.ACTIVE,
  ContestStatus.ENDED,
  ContestStatus.FINALIZED,
];
@Injectable()
export class ContestsService {
  constructor(
    @InjectRepository(ContestEntity)
    private readonly contestRepo: Repository<ContestEntity>,

    @InjectRepository(ContestExerciseEntity)
    private readonly contestExerciseRepo: Repository<ContestExerciseEntity>,

    @InjectRepository(ContestParticipantEntity)
    private readonly participantRepo: Repository<ContestParticipantEntity>,

    @InjectRepository(ContestResultEntity)
    private readonly resultRepo: Repository<ContestResultEntity>,

    @InjectRepository(ContestEventEntity)
    private readonly eventRepo: Repository<ContestEventEntity>,
  ) {}

  async create(dto: CreateContestDto) {
    const contest = this.contestRepo.create({
      ...dto,
      status: ContestStatus.DRAFT,
    });

    this.prepare(contest);
    await this.assertLearningPath(this.contestRepo.manager, dto.learningPathId);

    return this.contestRepo.save(contest);
  }

  findAll(query: GetContestsDto, user: AuthUser) {
    const qb = this.visibleContests(user);

    if (query.status) {
      qb.andWhere('contest.status = :status', { status: query.status });
    }
    if (query.visibility) {
      qb.andWhere('contest.visibility = :visibility', {
        visibility: query.visibility,
      });
    }
    if (query.search) {
      qb.andWhere('contest.title ILIKE :search', {
        search: `%${query.search}%`,
      });
    }

    return paginate(qb, query, 'startAt');
  }

  async findOne(id: string, user: AuthUser) {
    if (hasPermission(user, Permission.ACADEMY)) {
      const contest = await this.contestRepo
        .createQueryBuilder('contest')
        .addSelect('contest.inviteCode')
        .leftJoinAndSelect('contest.exercises', 'contestExercise')
        .leftJoinAndSelect('contestExercise.exercise', 'exercise')
        .where('contest.id = :id', { id })
        .orderBy('contestExercise.position', 'ASC')
        .addOrderBy('contestExercise.createdAt', 'ASC')
        .getOne();

      if (!contest) throw new NotFoundException('Contest not found');

      return contest;
    }

    return this.withRevealedExercises(await this.findVisible(id, user));
  }

  async findByInviteCode(inviteCode: string) {
    const contest = await this.contestRepo
      .createQueryBuilder('contest')
      .where('contest.inviteCode = :inviteCode', { inviteCode })
      .andWhere('contest.status IN (:...listed)', { listed: LISTED })
      .getOne();

    if (!contest) throw new NotFoundException('Invitation not found');

    return this.withRevealedExercises(contest);
  }

  update(id: string, dto: UpdateContestDto) {
    return this.contestRepo.manager.transaction(async (manager) => {
      const current = await this.lockDraft(manager, id);
      const contest = manager.merge(ContestEntity, current, dto);

      this.prepare(contest);
      await this.assertLearningPath(manager, dto.learningPathId);

      return manager.save(contest);
    });
  }

  publish(id: string) {
    return this.contestRepo.manager.transaction(async (manager) => {
      const contest = await this.lockDraft(manager, id);
      const now = new Date();
      const exercises = await manager
        .createQueryBuilder(ContestExerciseEntity, 'contestExercise')
        .innerJoin('contestExercise.exercise', 'exercise')
        .select('exercise.title', 'title')
        .addSelect('exercise.status', 'status')
        .addSelect('exercise.assessment_profile_id', 'assessmentProfileId')
        .addSelect(
          '(SELECT COUNT(*) FROM exercise_languages language WHERE language.exercise_id = exercise.id)::int',
          'languageCount',
        )
        .where('contestExercise.contestId = :id', { id })
        .orderBy('contestExercise.position', 'ASC')
        .addOrderBy('contestExercise.createdAt', 'ASC')
        .getRawMany<PublishableExercise>();
      const errors = publicationErrors(contest.endAt, exercises, now);

      if (errors.length) throw new BadRequestException(errors);

      contest.status = scheduledStatus(
        { ...contest, status: ContestStatus.PUBLISHED },
        now,
      );
      const saved = await manager.save(contest);
      await this.recordEvent(manager, id, ContestEventType.CONTEST_PUBLISHED, {
        status: saved.status,
      });

      return saved;
    });
  }

  unpublish(id: string) {
    return this.contestRepo.manager.transaction(async (manager) => {
      const contest = await this.lockContest(manager, id);

      if (
        !BEFORE_START.includes(contest.status) ||
        new Date() >= contest.startAt
      ) {
        throw new ConflictException(
          'Only a published contest that has not started can be unpublished',
        );
      }
      const registered = await manager.countBy(ContestParticipantEntity, {
        contestId: id,
        status: In(COMPETING),
      });
      if (registered) {
        throw new ConflictException(
          'A contest with registered participants cannot be unpublished',
        );
      }

      contest.status = ContestStatus.DRAFT;
      const saved = await manager.save(contest);
      await this.recordEvent(
        manager,
        id,
        ContestEventType.CONTEST_UNPUBLISHED,
        {},
      );

      return saved;
    });
  }

  cancel(id: string, cancelledBy: string, dto: CancelContestDto) {
    return this.contestRepo.manager.transaction(async (manager) => {
      const contest = await this.lockContest(manager, id);
      const cancellable =
        contest.status === ContestStatus.DRAFT ||
        (BEFORE_START.includes(contest.status) && new Date() < contest.startAt);

      if (!cancellable) {
        throw new ConflictException(
          'Only a contest that has not started can be cancelled',
        );
      }

      contest.status = ContestStatus.CANCELLED;
      const saved = await manager.save(contest);
      await this.recordEvent(manager, id, ContestEventType.CONTEST_CANCELLED, {
        cancelledBy,
        reason: dto.reason?.trim() || null,
      });

      return saved;
    });
  }

  advance(now = new Date()) {
    return this.contestRepo.manager.transaction(async (manager) => {
      const [moved] = await manager.query<
        [{ id: string; from: ContestStatus; to: ContestStatus }[], number]
      >(ADVANCE_SCHEDULES, [now, SCHEDULED_STATUSES]);
      const [finalized] = await manager.query<[{ id: string }[], number]>(
        FINALIZE_ENDED,
        [COMPLETED_STATUSES],
      );
      for (const { id } of finalized) {
        await finalizeContestResults(manager, id);
      }
      const events = [
        ...moved.map(({ id, from, to }) =>
          manager.create(ContestEventEntity, {
            contestId: id,
            eventType: ContestEventType.STATUS_CHANGED,
            eventData: { from, to },
          }),
        ),
        ...finalized.map(({ id }) =>
          manager.create(ContestEventEntity, {
            contestId: id,
            eventType: ContestEventType.RESULTS_FINALIZED,
            eventData: {},
          }),
        ),
      ];
      if (events.length) await manager.save(events);

      return { advanced: moved.length, finalized: finalized.length };
    });
  }

  async rotateInviteCode(id: string) {
    const contest = await this.findById(id);

    if (contest.visibility !== ContestVisibility.PRIVATE) {
      throw new BadRequestException('Only private contests have invite codes');
    }
    if (!INVITES_ROTATABLE.includes(contest.status)) {
      throw new ConflictException(
        'The invite code of a finished contest cannot be changed',
      );
    }

    const inviteCode = generateInviteCode();
    await this.contestRepo.update(id, { inviteCode });

    return { inviteCode };
  }

  async remove(id: string) {
    const contest = await this.findById(id);

    if (!DELETABLE_STATUSES.includes(contest.status)) {
      throw new ConflictException(
        'Only draft or cancelled contests can be deleted',
      );
    }

    await this.contestRepo.remove(contest);
  }

  addExercise(contestId: string, dto: CreateContestExerciseDto) {
    return this.contestRepo.manager.transaction(async (manager) => {
      await this.lockDraft(manager, contestId);

      return manager.save(
        manager.create(ContestExerciseEntity, { ...dto, contestId }),
      );
    });
  }

  updateExercise(contestId: string, id: string, dto: UpdateContestExerciseDto) {
    return this.contestRepo.manager.transaction(async (manager) => {
      await this.lockDraft(manager, contestId);
      const contestExercise = await this.findContestExercise(
        manager,
        contestId,
        id,
      );

      return manager.save(
        manager.merge(ContestExerciseEntity, contestExercise, dto),
      );
    });
  }

  removeExercise(contestId: string, id: string) {
    return this.contestRepo.manager.transaction(async (manager) => {
      await this.lockDraft(manager, contestId);
      const contestExercise = await this.findContestExercise(
        manager,
        contestId,
        id,
      );

      await manager.remove(contestExercise);
    });
  }

  async findParticipants(contestId: string, query: GetContestParticipantsDto) {
    await this.findById(contestId);

    const qb = this.participantRepo
      .createQueryBuilder('participant')
      .where('participant.contestId = :contestId', { contestId });

    if (query.status) {
      qb.andWhere('participant.status = :status', { status: query.status });
    }

    return paginate(qb, query, 'registeredAt');
  }

  async leaderboard(contestId: string, query: PaginationDto, user: AuthUser) {
    await this.findVisible(contestId, user);

    const qb = this.resultRepo
      .createQueryBuilder('result')
      .innerJoinAndSelect('result.contestParticipant', 'participant')
      .where('result.contestId = :contestId', { contestId })
      .orderBy('result.rank', 'ASC', 'NULLS LAST')
      .addOrderBy('result.totalScore', 'DESC');

    return paginate(qb, query);
  }

  disqualify(
    contestId: string,
    participantId: string,
    disqualifiedBy: string,
    dto: DisqualifyParticipantDto,
  ) {
    return this.contestRepo.manager.transaction(async (manager) => {
      await lockContestScores(manager, contestId);
      const participant = await this.lockParticipant(
        manager,
        contestId,
        participantId,
      );

      if (!COMPETING.includes(participant.status)) {
        throw new ConflictException(
          'Only a registered participant can be disqualified',
        );
      }

      const saved = await manager.save(
        manager.merge(ContestParticipantEntity, participant, {
          status: ContestParticipantStatus.DISQUALIFIED,
          disqualifiedAt: new Date(),
          disqualificationReason: dto.reason,
        }),
      );
      await this.recordEvent(
        manager,
        contestId,
        ContestEventType.PARTICIPANT_DISQUALIFIED,
        { participantId, disqualifiedBy, reason: dto.reason },
      );
      await rankContest(manager, contestId);

      return saved;
    });
  }

  reinstate(contestId: string, participantId: string, reinstatedBy: string) {
    return this.contestRepo.manager.transaction(async (manager) => {
      await lockContestScores(manager, contestId);
      const participant = await this.lockParticipant(
        manager,
        contestId,
        participantId,
      );

      if (participant.status !== ContestParticipantStatus.DISQUALIFIED) {
        throw new ConflictException(
          'Only a disqualified participant can be reinstated',
        );
      }

      const submitted = await manager.existsBy(ContestSubmissionEntity, {
        contestParticipantId: participantId,
      });
      const saved = await manager.save(
        manager.merge(ContestParticipantEntity, participant, {
          status: submitted
            ? ContestParticipantStatus.ACTIVE
            : ContestParticipantStatus.REGISTERED,
          disqualifiedAt: null,
          disqualificationReason: null,
        }),
      );
      await this.recordEvent(
        manager,
        contestId,
        ContestEventType.PARTICIPANT_REINSTATED,
        { participantId, reinstatedBy },
      );
      await rankContest(manager, contestId);

      return saved;
    });
  }

  async findEvents(contestId: string, query: PaginationDto) {
    await this.findById(contestId);

    const qb = this.eventRepo
      .createQueryBuilder('event')
      .where('event.contestId = :contestId', { contestId });

    return paginate(qb, query);
  }

  findById(id: string) {
    return findOneOrFail(this.contestRepo, { where: { id } }, 'Contest');
  }

  private visibleContests(user: AuthUser) {
    const qb = this.contestRepo.createQueryBuilder('contest');

    if (hasPermission(user, Permission.ACADEMY)) return qb;

    return qb
      .andWhere('contest.status IN (:...listed)', { listed: LISTED })
      .andWhere(
        `(contest.visibility = :public OR EXISTS (
          SELECT 1 FROM contest_participants participant
          WHERE participant.contest_id = contest.id
            AND participant.learner_reference = :learner
        ))`,
        { public: ContestVisibility.PUBLIC, learner: user.id },
      );
  }

  private async findVisible(id: string, user: AuthUser) {
    const contest = await this.visibleContests(user)
      .andWhere('contest.id = :id', { id })
      .getOne();

    if (!contest) throw new NotFoundException('Contest not found');

    return contest;
  }

  private async withRevealedExercises(contest: ContestEntity) {
    if (!EXERCISES_REVEALED.includes(scheduledStatus(contest, new Date()))) {
      return contest;
    }

    contest.exercises = await this.contestExerciseRepo
      .createQueryBuilder('contestExercise')
      .innerJoin('contestExercise.exercise', 'exercise')
      .addSelect([
        'exercise.id',
        'exercise.title',
        'exercise.description',
        'exercise.instructions',
        'exercise.inputDescription',
        'exercise.outputDescription',
        'exercise.samples',
        'exercise.difficulty',
        'exercise.exerciseType',
        'exercise.timeLimit',
        'exercise.memoryLimit',
      ])
      .where('contestExercise.contestId = :id', { id: contest.id })
      .orderBy('contestExercise.position', 'ASC')
      .addOrderBy('contestExercise.createdAt', 'ASC')
      .getMany();

    return contest;
  }

  private findContestExercise(
    manager: EntityManager,
    contestId: string,
    id: string,
  ) {
    return findOneOrFail(
      manager.getRepository(ContestExerciseEntity),
      { where: { id, contestId } },
      'Contest exercise',
    );
  }

  private async lockContest(manager: EntityManager, id: string) {
    const contest = await manager
      .createQueryBuilder(ContestEntity, 'contest')
      .addSelect('contest.inviteCode')
      .where('contest.id = :id', { id })
      .setLock('pessimistic_write')
      .getOne();

    if (!contest) throw new NotFoundException('Contest not found');

    return contest;
  }

  private async lockParticipant(
    manager: EntityManager,
    contestId: string,
    participantId: string,
  ) {
    const contest = await this.lockContest(manager, contestId);

    if (CLOSED.includes(contest.status)) {
      throw new ConflictException(
        'Participants of a finalized or cancelled contest cannot be changed',
      );
    }

    return findOneOrFail(
      manager.getRepository(ContestParticipantEntity),
      { where: { id: participantId, contestId } },
      'Participant',
    );
  }

  private async assertLearningPath(
    manager: EntityManager,
    learningPathId: string | null | undefined,
  ) {
    if (
      learningPathId &&
      !(await manager.existsBy(LearningPathEntity, { id: learningPathId }))
    ) {
      throw new BadRequestException('Learning path not found');
    }
  }

  private async lockDraft(manager: EntityManager, id: string) {
    const contest = await this.lockContest(manager, id);

    if (contest.status !== ContestStatus.DRAFT) {
      throw new ConflictException('Only draft contests can be changed');
    }

    return contest;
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

  private prepare(contest: ContestEntity) {
    const errors = scheduleErrors(contest);

    if (errors.length) throw new BadRequestException(errors);

    if (contest.visibility === ContestVisibility.PRIVATE) {
      contest.inviteCode ??= generateInviteCode();
    }
  }
}
