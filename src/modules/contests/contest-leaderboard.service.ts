import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';

import {
  ContestParticipantStatus,
  Permission,
} from '@/common/constants.common';
import {
  ContestEntity,
  ContestExerciseScoreEntity,
  ContestResultEntity,
} from '@/database/models/contests.models';
import { hasPermission } from '@/helpers/permission.helper';
import type { AuthUser } from '@/types/auth';
import { LeaderboardScope, leaderboardScope } from './contest-leaderboard';
import { ContestsService } from './contests.service';

export interface Page {
  page: number;
  limit: number;
}

export interface LeaderboardEntry {
  rank: number | null;
  participantId: string;
  learnerReference: string;
  name: string | null;
  avatarSeed: string | null;
  avatarUrl: string | null;
  totalScore: number;
  lastImprovedAt: Date | null;
  exercisesCompleted: number;
  totalSubmissions: number;
  disqualified?: boolean;
  exercises: {
    contestExerciseId: string;
    score: number;
    attempts: number;
    achievedAt: Date | null;
  }[];
}

@Injectable()
export class ContestLeaderboardService {
  constructor(
    @InjectRepository(ContestResultEntity)
    private readonly resultRepo: Repository<ContestResultEntity>,

    @InjectRepository(ContestExerciseScoreEntity)
    private readonly scoreRepo: Repository<ContestExerciseScoreEntity>,

    private readonly contestsService: ContestsService,
  ) {}

  async view(contestId: string, user: AuthUser, page: Page) {
    const contest = await this.contestsService.findVisible(contestId, user);
    const now = new Date();
    const scope = leaderboardScope(
      contest,
      hasPermission(user, Permission.ACADEMY),
      now,
    );
    const [standings, mine] = await Promise.all([
      scope === LeaderboardScope.OWN
        ? null
        : this.standings(contestId, scope, page),
      this.standingsOf(contestId, [user.id]),
    ]);

    return {
      contestId,
      scope,
      standings,
      me: mine.get(user.id) ?? null,
      serverTime: now,
    };
  }

  findContest(contestId: string) {
    return this.contestsService.findById(contestId);
  }

  scope(contest: ContestEntity, staff: boolean) {
    return leaderboardScope(contest, staff, new Date());
  }

  async standings(contestId: string, scope: LeaderboardScope, page: Page) {
    const qb = this.resultRepo
      .createQueryBuilder('result')
      .innerJoinAndSelect('result.contestParticipant', 'participant')
      .where('result.contestId = :contestId', { contestId })
      .orderBy('result.rank', 'ASC', 'NULLS LAST')
      .addOrderBy('result.totalScore', 'DESC')
      .addOrderBy('result.lastImprovedAt', 'ASC', 'NULLS LAST')
      .addOrderBy('participant.registeredAt', 'ASC')
      .addOrderBy('result.id', 'ASC')
      .skip((page.page - 1) * page.limit)
      .take(page.limit);

    if (scope !== LeaderboardScope.STAFF) {
      qb.andWhere('participant.status <> :disqualified', {
        disqualified: ContestParticipantStatus.DISQUALIFIED,
      });
    }

    const [results, total] = await qb.getManyAndCount();
    const items = await this.entries(results, scope === LeaderboardScope.STAFF);
    const totalPages = Math.ceil(total / page.limit);

    return {
      items,
      meta: {
        page: page.page,
        limit: page.limit,
        total,
        totalPages,
        hasNext: page.page < totalPages,
        hasPrevious: page.page > 1,
      },
    };
  }

  async standingsOf(contestId: string, learnerReferences: string[]) {
    if (!learnerReferences.length) return new Map<string, LeaderboardEntry>();

    const results = await this.resultRepo
      .createQueryBuilder('result')
      .innerJoinAndSelect('result.contestParticipant', 'participant')
      .where('result.contestId = :contestId', { contestId })
      .andWhere('participant.learnerReference IN (:...learnerReferences)', {
        learnerReferences,
      })
      .getMany();
    const entries = await this.entries(results, true);

    return new Map(entries.map((entry) => [entry.learnerReference, entry]));
  }

  private async entries(results: ContestResultEntity[], flagged: boolean) {
    const scores = results.length
      ? await this.scoreRepo.find({
          where: {
            contestParticipantId: In(
              results.map((result) => result.contestParticipantId),
            ),
          },
          order: { createdAt: 'ASC' },
        })
      : [];

    return results.map((result): LeaderboardEntry => {
      const participant = result.contestParticipant;

      return {
        rank: result.rank,
        participantId: participant.id,
        learnerReference: participant.learnerReference,
        name: participant.displayName,
        avatarSeed: participant.avatarSeed,
        avatarUrl: participant.avatarUrl,
        totalScore: result.totalScore,
        lastImprovedAt: result.lastImprovedAt,
        exercisesCompleted: result.exercisesCompleted,
        totalSubmissions: result.totalSubmissions,
        ...(flagged && {
          disqualified:
            participant.status === ContestParticipantStatus.DISQUALIFIED,
        }),
        exercises: scores
          .filter((score) => score.contestParticipantId === participant.id)
          .map((score) => ({
            contestExerciseId: score.contestExerciseId,
            score: score.score,
            attempts: score.attempts,
            achievedAt: score.achievedAt,
          })),
      };
    });
  }
}
