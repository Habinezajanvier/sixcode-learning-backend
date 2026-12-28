import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';

import { HttpExceptionFilter } from './common/http-exception.filter';
import { loadRateLimits } from './common/rate-limit.config';
import { ResponseInterceptor } from './common/response.interceptor';
import dbConnection, { DbConnection } from './database';
import { AuthGuard } from './guards/auth.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { AuthModule } from './modules/auth/auth.module';
import { AssessmentProfilesModule } from './modules/assessment-profiles/assessment-profiles.module';
import { ContestsModule } from './modules/contests/contests.module';
import { CourseModulesModule } from './modules/course-modules/course-modules.module';
import { CoursesModule } from './modules/courses/courses.module';
import { ExecutionProfilesModule } from './modules/execution-profiles/execution-profiles.module';
import { ExercisesModule } from './modules/exercises/exercises.module';
import { FilesModule } from './modules/files/files.module';
import { GradingModule } from './modules/grading/grading.module';
import { SubmissionLifecycleModule } from './modules/submission-lifecycle/submission-lifecycle.module';
import { HealthModule } from './modules/health/health.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { LearningPathsModule } from './modules/learning-paths/learning-paths.module';
import { LessonsModule } from './modules/lessons/lessons.module';
import { MessagingModule } from './modules/messaging/messaging.module';
import { ProgressModule } from './modules/progress/progress.module';
import { SubmissionsModule } from './modules/submissions/submissions.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: loadRateLimits,
    }),
    TypeOrmModule.forRootAsync({
      useFactory: () => dbConnection.options,
      dataSourceFactory: async () => {
        await DbConnection.instance.initializeDb();
        return dbConnection;
      },
    }),
    MessagingModule,
    HealthModule,
    AuthModule,
    LearningPathsModule,
    CoursesModule,
    CourseModulesModule,
    LessonsModule,
    ExercisesModule,
    ExecutionProfilesModule,
    AssessmentProfilesModule,
    SubmissionsModule,
    GradingModule,
    SubmissionLifecycleModule,
    ProgressModule,
    ContestsModule,
    FilesModule,
    JobsModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule {}
