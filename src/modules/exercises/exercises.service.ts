import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  ExerciseEntity,
  ExerciseFileEntity,
} from '@/database/models/exercises.models';
import { LessonEntity } from '@/database/models/lessons.models';
import { paginate } from '@/helpers/pagination.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import { CreateExerciseDto } from './dto/create-exercise.dto';
import {
  CreateExerciseFileDto,
  UpdateExerciseFileDto,
} from './dto/exercise-file.dto';
import { GetExercisesDto } from './dto/get-exercises.dto';
import { UpdateExerciseDto } from './dto/update-exercise.dto';

@Injectable()
export class ExercisesService {
  constructor(
    @InjectRepository(ExerciseEntity)
    private readonly exerciseRepo: Repository<ExerciseEntity>,

    @InjectRepository(ExerciseFileEntity)
    private readonly fileRepo: Repository<ExerciseFileEntity>,

    @InjectRepository(LessonEntity)
    private readonly lessonRepo: Repository<LessonEntity>,
  ) {}

  async create(dto: CreateExerciseDto) {
    const exercise = this.exerciseRepo.create(dto);

    await this.assertLessonInModule(exercise);

    return this.exerciseRepo.save(exercise);
  }

  findAll(query: GetExercisesDto) {
    const qb = this.exerciseRepo.createQueryBuilder('exercise');

    if (query.moduleId) {
      qb.andWhere('exercise.moduleId = :moduleId', {
        moduleId: query.moduleId,
      });
    }
    if (query.lessonId) {
      qb.andWhere('exercise.lessonId = :lessonId', {
        lessonId: query.lessonId,
      });
    }
    if (query.status) {
      qb.andWhere('exercise.status = :status', { status: query.status });
    }
    if (query.difficulty) {
      qb.andWhere('exercise.difficulty = :difficulty', {
        difficulty: query.difficulty,
      });
    }
    if (query.exerciseType) {
      qb.andWhere('exercise.exerciseType = :exerciseType', {
        exerciseType: query.exerciseType,
      });
    }
    if (query.search) {
      qb.andWhere('exercise.title ILIKE :search', {
        search: `%${query.search}%`,
      });
    }

    return paginate(qb, query);
  }

  findOne(id: string) {
    return findOneOrFail(
      this.exerciseRepo,
      {
        where: { id },
        relations: { files: true, executionProfile: true },
        order: { files: { filePath: 'ASC' } },
      },
      'Exercise',
    );
  }

  async update(id: string, dto: UpdateExerciseDto) {
    const exercise = this.exerciseRepo.merge(await this.findById(id), dto);

    await this.assertLessonInModule(exercise);

    return this.exerciseRepo.save(exercise);
  }

  async remove(id: string) {
    const exercise = await this.findById(id);

    await this.exerciseRepo.remove(exercise);
  }

  async addFile(exerciseId: string, dto: CreateExerciseFileDto) {
    await this.findById(exerciseId);

    return this.fileRepo.save(this.fileRepo.create({ ...dto, exerciseId }));
  }

  async updateFile(
    exerciseId: string,
    fileId: string,
    dto: UpdateExerciseFileDto,
  ) {
    const file = await this.findFile(exerciseId, fileId);

    return this.fileRepo.save(this.fileRepo.merge(file, dto));
  }

  async removeFile(exerciseId: string, fileId: string) {
    const file = await this.findFile(exerciseId, fileId);

    await this.fileRepo.remove(file);
  }

  findById(id: string) {
    return findOneOrFail(this.exerciseRepo, { where: { id } }, 'Exercise');
  }

  private findFile(exerciseId: string, id: string) {
    return findOneOrFail(
      this.fileRepo,
      { where: { id, exerciseId } },
      'Exercise file',
    );
  }

  private async assertLessonInModule(exercise: ExerciseEntity) {
    if (!exercise.lessonId) return;

    const belongs = await this.lessonRepo.existsBy({
      id: exercise.lessonId,
      moduleId: exercise.moduleId,
    });

    if (!belongs) {
      throw new BadRequestException(
        'The lesson must belong to the same module as the exercise',
      );
    }
  }
}
