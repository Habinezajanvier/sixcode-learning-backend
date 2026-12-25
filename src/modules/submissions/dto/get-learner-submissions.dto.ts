import { IsOptional, IsString, Length } from 'class-validator';

import { GetSubmissionsDto } from './get-submissions.dto';

export class GetLearnerSubmissionsDto extends GetSubmissionsDto {
  @IsOptional()
  @IsString()
  @Length(1, 255)
  learnerReference?: string;
}
