import { PickType } from '@nestjs/swagger';

import { PaginationDto } from '@/common/pagination.dto';

export class GetLeaderboardDto extends PickType(PaginationDto, [
  'page',
  'limit',
] as const) {}
