import { NotFoundException } from '@nestjs/common';
import type { FindOneOptions, ObjectLiteral, Repository } from 'typeorm';

export async function findOneOrFail<T extends ObjectLiteral>(
  repository: Repository<T>,
  options: FindOneOptions<T>,
  label: string,
): Promise<T> {
  const entity = await repository.findOne(options);

  if (!entity) throw new NotFoundException(`${label} not found`);

  return entity;
}
