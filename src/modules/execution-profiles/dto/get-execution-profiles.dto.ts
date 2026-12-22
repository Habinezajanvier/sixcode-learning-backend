import { IsEnum, IsOptional, IsString } from 'class-validator';

import { RuntimeType } from '@/common/constants.common';
import { SearchDto } from '@/common/pagination.dto';

export class GetExecutionProfilesDto extends SearchDto {
  @IsOptional()
  @IsEnum(RuntimeType)
  runtimeType?: RuntimeType;

  @IsOptional()
  @IsString()
  technology?: string;
}
