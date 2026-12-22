import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { CourseEntity } from '@/database/models/courses.models';
import { paginate } from '@/helpers/pagination.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import { CreateCourseDto } from './dto/create-course.dto';
import { GetCoursesDto } from './dto/get-courses.dto';
import { UpdateCourseDto } from './dto/update-course.dto';

@Injectable()
export class CoursesService {
  constructor(
    @InjectRepository(CourseEntity)
    private readonly courseRepo: Repository<CourseEntity>,
  ) {}

  create(dto: CreateCourseDto) {
    return this.courseRepo.save(this.courseRepo.create(dto));
  }

  findAll(query: GetCoursesDto) {
    const qb = this.courseRepo.createQueryBuilder('course');

    if (query.learningPathId) {
      qb.andWhere('course.learningPathId = :learningPathId', {
        learningPathId: query.learningPathId,
      });
    }
    if (query.status) {
      qb.andWhere('course.status = :status', { status: query.status });
    }
    if (query.search) {
      qb.andWhere('course.title ILIKE :search', {
        search: `%${query.search}%`,
      });
    }

    return paginate(qb, query);
  }

  findOne(id: string) {
    return findOneOrFail(
      this.courseRepo,
      {
        where: { id },
        relations: { modules: true },
        order: { modules: { position: 'ASC', createdAt: 'ASC' } },
      },
      'Course',
    );
  }

  async update(id: string, dto: UpdateCourseDto) {
    const course = await this.findById(id);

    return this.courseRepo.save(this.courseRepo.merge(course, dto));
  }

  async remove(id: string) {
    const course = await this.findById(id);

    await this.courseRepo.remove(course);
  }

  findById(id: string) {
    return findOneOrFail(this.courseRepo, { where: { id } }, 'Course');
  }
}
