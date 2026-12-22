import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ModuleEntity } from '@/database/models/modules.models';
import { paginate } from '@/helpers/pagination.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import { CreateModuleDto } from './dto/create-module.dto';
import { GetModulesDto } from './dto/get-modules.dto';
import { UpdateModuleDto } from './dto/update-module.dto';

@Injectable()
export class CourseModulesService {
  constructor(
    @InjectRepository(ModuleEntity)
    private readonly moduleRepo: Repository<ModuleEntity>,
  ) {}

  create(dto: CreateModuleDto) {
    return this.moduleRepo.save(this.moduleRepo.create(dto));
  }

  findAll(query: GetModulesDto) {
    const qb = this.moduleRepo.createQueryBuilder('module');

    if (query.courseId) {
      qb.andWhere('module.courseId = :courseId', { courseId: query.courseId });
    }
    if (query.search) {
      qb.andWhere('module.title ILIKE :search', {
        search: `%${query.search}%`,
      });
    }

    return paginate(qb, query);
  }

  findOne(id: string) {
    return findOneOrFail(
      this.moduleRepo,
      {
        where: { id },
        relations: { lessons: true, exercises: true },
        order: {
          lessons: { position: 'ASC', createdAt: 'ASC' },
          exercises: { position: 'ASC', createdAt: 'ASC' },
        },
      },
      'Module',
    );
  }

  async update(id: string, dto: UpdateModuleDto) {
    const courseModule = await this.findById(id);

    return this.moduleRepo.save(this.moduleRepo.merge(courseModule, dto));
  }

  async remove(id: string) {
    const courseModule = await this.findById(id);

    await this.moduleRepo.remove(courseModule);
  }

  findById(id: string) {
    return findOneOrFail(this.moduleRepo, { where: { id } }, 'Module');
  }
}
