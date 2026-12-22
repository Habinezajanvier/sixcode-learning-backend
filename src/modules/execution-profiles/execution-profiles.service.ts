import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ExecutionProfileEntity } from '@/database/models/execution.models';
import { paginate } from '@/helpers/pagination.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import { CreateExecutionProfileDto } from './dto/create-execution-profile.dto';
import { GetExecutionProfilesDto } from './dto/get-execution-profiles.dto';
import { UpdateExecutionProfileDto } from './dto/update-execution-profile.dto';
import { executionProfileErrors } from './execution-settings';

@Injectable()
export class ExecutionProfilesService {
  constructor(
    @InjectRepository(ExecutionProfileEntity)
    private readonly profileRepo: Repository<ExecutionProfileEntity>,
  ) {}

  create(dto: CreateExecutionProfileDto) {
    return this.save(this.profileRepo.create(dto));
  }

  findAll(query: GetExecutionProfilesDto) {
    const qb = this.profileRepo.createQueryBuilder('profile');

    if (query.runtimeType) {
      qb.andWhere('profile.runtimeType = :runtimeType', {
        runtimeType: query.runtimeType,
      });
    }
    if (query.provider) {
      qb.andWhere('profile.provider = :provider', {
        provider: query.provider,
      });
    }
    if (query.language) {
      qb.andWhere('profile.language = :language', {
        language: query.language,
      });
    }
    if (query.search) {
      qb.andWhere('profile.name ILIKE :search', {
        search: `%${query.search}%`,
      });
    }

    return paginate(qb, query);
  }

  async update(id: string, dto: UpdateExecutionProfileDto) {
    const profile = await this.findById(id);

    return this.save(this.profileRepo.merge(profile, dto));
  }

  async remove(id: string) {
    const profile = await this.findById(id);

    await this.profileRepo.remove(profile);
  }

  findById(id: string) {
    return findOneOrFail(
      this.profileRepo,
      { where: { id } },
      'Execution profile',
    );
  }

  private save(profile: ExecutionProfileEntity) {
    const errors = executionProfileErrors(profile);

    if (errors.length) throw new BadRequestException(errors);

    return this.profileRepo.save(profile);
  }
}
