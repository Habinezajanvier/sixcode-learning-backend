import { IsOptional, IsUUID } from 'class-validator';

export class GetProgressDto {
  @IsOptional()
  @IsUUID()
  courseId?: string;

  @IsOptional()
  @IsUUID()
  moduleId?: string;
}
