import { IsUUID } from 'class-validator';

import { SourceSnapshotDto } from '@/modules/submissions/dto/create-submission.dto';

export class CreateContestSubmissionDto extends SourceSnapshotDto {
  @IsUUID()
  contestExerciseId: string;
}
