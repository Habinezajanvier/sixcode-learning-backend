import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ContestStatus } from '@/common/constants.common';
import { PaginationDto } from '@/common/pagination.dto';
import {
  ContestEntity,
  ContestEventEntity,
  ContestExerciseEntity,
  ContestParticipantEntity,
  ContestResultEntity,
} from '@/database/models/contests.models';
import { paginate } from '@/helpers/pagination.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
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

    this.assertSchedule(contest);

    return this.contestRepo.save(contest);
  }

  findAll(query: GetContestsDto) {
    const qb = this.contestRepo.createQueryBuilder('contest');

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

  findOne(id: string) {
    return findOneOrFail(
      this.contestRepo,
      {
        where: { id },
        relations: { exercises: { exercise: true } },
        order: { exercises: { position: 'ASC', createdAt: 'ASC' } },
      },
      'Contest',
    );
  }

  async update(id: string, dto: UpdateContestDto) {
    const contest = this.contestRepo.merge(await this.findById(id), dto);

    this.assertSchedule(contest);

    return this.contestRepo.save(contest);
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

  async leaderboard(contestId: string, query: PaginationDto) {
    await this.findById(contestId);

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

  private findContestExercise(contestId: string, id: string) {
    return findOneOrFail(
      this.contestExerciseRepo,
      { where: { id, contestId } },
      'Contest exercise',
    );
  }

  private assertSchedule(contest: ContestEntity) {
    const { startAt, endAt, registrationStartAt, registrationEndAt } = contest;

    if (startAt >= endAt) {
      throw new BadRequestException('startAt must be before endAt');
    }
    if (
      registrationStartAt &&
      registrationEndAt &&
      registrationStartAt >= registrationEndAt
    ) {
      throw new BadRequestException(
        'registrationStartAt must be before registrationEndAt',
      );
    }
    if (registrationEndAt && registrationEndAt > endAt) {
      throw new BadRequestException(
        'registrationEndAt must not be after endAt',
      );
    }
  }
}
