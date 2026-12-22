import { BadRequestException } from '@nestjs/common';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';

import { OrderType, PaginationDto } from '@/common/pagination.dto';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrevious: boolean;
}

export interface PaginatedResult<T> {
  items: T[];
  meta: PaginationMeta;
}

export function isPaginated(data: unknown): data is PaginatedResult<unknown> {
  return (
    typeof data === 'object' &&
    data !== null &&
    Array.isArray((data as PaginatedResult<unknown>).items) &&
    typeof (data as PaginatedResult<unknown>).meta === 'object'
  );
}

export async function paginate<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  query: PaginationDto,
  defaultOrderBy = 'createdAt',
): Promise<PaginatedResult<T>> {
  const { page, limit } = query;
  const hasOrdering = Object.keys(qb.expressionMap.orderBys).length > 0;

  if (query.orderBy || !hasOrdering) applyOrdering(qb, query, defaultOrderBy);

  const [items, total] = await qb
    .skip((page - 1) * limit)
    .take(limit)
    .getManyAndCount();

  const totalPages = Math.ceil(total / limit);

  return {
    items,
    meta: {
      page,
      limit,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrevious: page > 1,
    },
  };
}

function applyOrdering<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  query: PaginationDto,
  defaultOrderBy: string,
): void {
  const requested = query.orderBy?.trim() || defaultOrderBy;
  const metadata = qb.expressionMap.mainAlias?.metadata;
  const column = metadata?.columns.find(
    (candidate) =>
      candidate.propertyName === requested ||
      candidate.databaseName === requested,
  );

  if (!column) {
    throw new BadRequestException(`Cannot order by "${requested}"`);
  }

  qb.orderBy(
    `${qb.alias}.${column.propertyName}`,
    query.orderType === OrderType.ASC ? 'ASC' : 'DESC',
  );
}
