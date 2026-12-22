import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { LearningPathEntity } from '@/database/models/learning-paths.models';
import { paginate } from '@/helpers/pagination.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import { CreateLearningPathDto } from './dto/create-learning-path.dto';
import { GetLearningPathsDto } from './dto/get-learning-paths.dto';
import { UpdateLearningPathDto } from './dto/update-learning-path.dto';

@Injectable()
export class LearningPathsService {
  constructor(
    @InjectRepository(LearningPathEntity)
    private readonly learningPathRepo: Repository<LearningPathEntity>,
  ) {}

  create(dto: CreateLearningPathDto) {
    return this.learningPathRepo.save(this.learningPathRepo.create(dto));
  }

  findAll(query: GetLearningPathsDto) {
    const qb = this.learningPathRepo.createQueryBuilder('path');

    if (query.status)
      qb.andWhere('path.status = :status', { status: query.status });
    if (query.difficulty) {
      qb.andWhere('path.difficulty = :difficulty', {
        difficulty: query.difficulty,
      });
    }
    if (query.search) {
      qb.andWhere('path.title ILIKE :search', { search: `%${query.search}%` });
    }

    return paginate(qb, query);
  }

  findOne(id: string) {
    return findOneOrFail(
      this.learningPathRepo,
      {
        where: { id },
        relations: { courses: true },
        order: { courses: { position: 'ASC', createdAt: 'ASC' } },
      },
      'Learning path',
    );
  }

  async update(id: string, dto: UpdateLearningPathDto) {
    const path = await this.findById(id);

    return this.learningPathRepo.save(this.learningPathRepo.merge(path, dto));
  }

  async remove(id: string) {
    const path = await this.findById(id);

    await this.learningPathRepo.remove(path);
  }

  findById(id: string) {
    return findOneOrFail(
      this.learningPathRepo,
      { where: { id } },
      'Learning path',
    );
  }
}
