import { DataSource } from 'typeorm';

import {
  AssessmentProfileEntity,
  AssessmentProfileVersionEntity,
  TestCaseEntity,
} from '@/database/models/assessment.models';
import { CourseEntity } from '@/database/models/courses.models';
import { ExerciseEntity } from '@/database/models/exercises.models';
import { LearningPathEntity } from '@/database/models/learning-paths.models';
import { LessonEntity } from '@/database/models/lessons.models';
import {
  EnrollmentEntity,
  ExerciseProgressEntity,
  LessonProgressEntity,
} from '@/database/models/progress.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { AssessmentProfilesService } from '@/modules/assessment-profiles/assessment-profiles.service';
import { ProgressService } from '@/modules/progress/progress.service';
import { SubmissionsService } from '@/modules/submissions/submissions.service';

export function assessmentProfilesService(db: DataSource) {
  return new AssessmentProfilesService(
    db.getRepository(AssessmentProfileEntity),
    db.getRepository(TestCaseEntity),
    db.getRepository(AssessmentProfileVersionEntity),
  );
}

export function progressService(db: DataSource) {
  return new ProgressService(
    db.getRepository(EnrollmentEntity),
    db.getRepository(LessonProgressEntity),
    db.getRepository(ExerciseProgressEntity),
    db.getRepository(LearningPathEntity),
    db.getRepository(CourseEntity),
    db.getRepository(LessonEntity),
  );
}

export function submissionsService(db: DataSource) {
  return new SubmissionsService(
    db.getRepository(SubmissionEntity),
    db.getRepository(ExerciseEntity),
    progressService(db),
    assessmentProfilesService(db),
  );
}
