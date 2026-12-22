import { IsUUID } from 'class-validator';

export class EnrollDto {
  @IsUUID()
  learningPathId: string;
}
