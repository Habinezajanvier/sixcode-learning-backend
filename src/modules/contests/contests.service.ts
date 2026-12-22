import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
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
} from '@/database/models/contests.models';
import { paginate } from '@/helpers/pagination.helper';
import { hasPermission } from '@/helpers/permission.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import type { AuthUser } from '@/types/auth';
import { generateInviteCode } from './contest-invites';
import { scheduleErrors } from './contest-schedule';
import {
  CreateContestExerciseDto,
  UpdateContestExerciseDto,
} from './dto/contest-exercise.dto';
import { CreateContestDto } from './dto/create-contest.dto';
import {
  GetContestParticipantsDto,
  GetContestsDto,
} from './dto/get-contests.dto';
import { UpdateContestDto } from './dto/update-contest.dto';

const DELETABLE_STATUSES = [ContestStatus.DRAFT, ContestStatus.CANCELLED];
const LISTED = Object.values(ContestStatus).filter(
  (status) => status !== ContestStatus.DRAFT,
);
const EXERCISES_REVEALED = [
  ContestStatus.ACTIVE,
  ContestStatus.ENDED,
  ContestStatus.FINALIZED,
];
const CLOCK_START = `LEAST(GREATEST("contest"."start_at", "participant"."registered_at"), "contest"."end_at")`;
const RESCHEDULE_PARTICIPANTS = `
  UPDATE "contest_participants" AS "participant" SET
    "started_at" = ${CLOCK_START},
    "deadline_at" = CASE
      WHEN "contest"."duration_minutes" IS NULL THEN "contest"."end_at"
      ELSE LEAST(${CLOCK_START} + make_interval(mins => "contest"."duration_minutes"), "contest"."end_at")
    END
  FROM "contests" AS "contest"
  WHERE "contest"."id" = "participant"."contest_id" AND "contest"."id" = $1`;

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

  create(dto: CreateContestDto) {
    const contest = this.contestRepo.create(dto);

    this.prepare(contest);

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
      const current = await manager
        .createQueryBuilder(ContestEntity, 'contest')
        .addSelect('contest.inviteCode')
        .where('contest.id = :id', { id })
        .setLock('pessimistic_write')
        .getOne();

      if (!current) throw new NotFoundException('Contest not found');

      const contest = manager.merge(ContestEntity, current, dto);

      this.prepare(contest);

      const saved = await manager.save(contest);
      await manager.query(RESCHEDULE_PARTICIPANTS, [id]);

      return saved;
    });
  }

  async rotateInviteCode(id: string) {
    const contest = await this.findById(id);

    if (contest.visibility !== ContestVisibility.PRIVATE) {
      throw new BadRequestException('Only private contests have invite codes');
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

  async addExercise(contestId: string, dto: CreateContestExerciseDto) {
    await this.findById(contestId);

    return this.contestExerciseRepo.save(
      this.contestExerciseRepo.create({ ...dto, contestId }),
    );
  }

  async updateExercise(
    contestId: string,
    id: string,
    dto: UpdateContestExerciseDto,
  ) {
    const contestExercise = await this.findContestExercise(contestId, id);

    return this.contestExerciseRepo.save(
      this.contestExerciseRepo.merge(contestExercise, dto),
    );
  }

  async removeExercise(contestId: string, id: string) {
    const contestExercise = await this.findContestExercise(contestId, id);

    await this.contestExerciseRepo.remove(contestExercise);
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
    if (!EXERCISES_REVEALED.includes(contest.status)) return contest;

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

  private findContestExercise(contestId: string, id: string) {
    return findOneOrFail(
      this.contestExerciseRepo,
      { where: { id, contestId } },
      'Contest exercise',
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
