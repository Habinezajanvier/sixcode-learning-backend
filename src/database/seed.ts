import { createHash } from 'node:crypto';
import type { EntityManager } from 'typeorm';

import {
  EnrollmentStatus,
  ExecutionMode,
  ExecutionProvider,
  ExerciseProgressStatus,
  ExerciseType,
  ExerciseVisibility,
  LessonContentType,
  LessonProgressStatus,
  NetworkAccess,
  PublicationStatus,
  RuntimeType,
} from '@/common/constants.common';
import { env } from './config';
import dbConnection from './index';
import { CourseEntity } from './models/courses.models';
import { ExecutionProfileEntity } from './models/execution.models';
import {
  ExerciseEntity,
  ExerciseFileEntity,
  ExerciseLanguageEntity,
} from './models/exercises.models';
import { LearningPathEntity } from './models/learning-paths.models';
import { LessonEntity } from './models/lessons.models';
import { ModuleEntity } from './models/modules.models';
import {
  EnrollmentEntity,
  ExerciseProgressEntity,
  LessonProgressEntity,
} from './models/progress.models';
import { PATHS, type ProfileKey } from './seeds/content.seed';

/**
 * Loads sample learning content for local development, and optionally sample
 * progress for one learner. Ids derive from names, so re-running updates rows
 * in place instead of duplicating them.
 *
 *   yarn db:seed                        content only
 *   yarn db:seed --learner=<user id>    content plus progress for that learner
 */

const id = (key: string) => {
  const h = createHash('sha1').update(`sixcode-seed:${key}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

const PROFILES: Record<ProfileKey, Partial<ExecutionProfileEntity>> = {
  'js-browser': {
    name: 'JavaScript (browser)',
    runtimeType: RuntimeType.BROWSER,
    provider: ExecutionProvider.BROWSER,
    language: 'javascript',
    languageVersion: 'ES2022',
    providerLanguageKey: null,
    executionMode: ExecutionMode.INTERACTIVE,
    entryPoint: 'index.js',
    timeLimit: 2000,
    timeout: 5000,
    memoryLimit: 128,
    cpuLimit: 1000,
  },
  'js-node': {
    name: 'JavaScript (Node.js 18)',
    runtimeType: RuntimeType.CONTAINER,
    provider: ExecutionProvider.JUDGE0,
    language: 'javascript',
    languageVersion: '18.15.0',
    providerLanguageKey: '93',
    executionMode: ExecutionMode.BATCH,
    entryPoint: 'index.js',
    timeLimit: 2000,
    timeout: 10000,
    memoryLimit: 256,
    cpuLimit: 1000,
  },
  python: {
    name: 'Python 3.8',
    runtimeType: RuntimeType.CONTAINER,
    provider: ExecutionProvider.JUDGE0,
    language: 'python',
    languageVersion: '3.8.1',
    providerLanguageKey: '71',
    executionMode: ExecutionMode.BATCH,
    entryPoint: 'main.py',
    timeLimit: 2000,
    timeout: 10000,
    memoryLimit: 256,
    cpuLimit: 1000,
  },
};

const FILE_LANGUAGE: Record<ProfileKey, string> = {
  'js-browser': 'javascript',
  'js-node': 'javascript',
  python: 'python',
};

const counts = { paths: 0, courses: 0, modules: 0, lessons: 0, exercises: 0 };

async function seedContent(em: EntityManager) {
  for (const [key, profile] of Object.entries(PROFILES)) {
    await em.save(ExecutionProfileEntity, {
      id: id(`profile:${key}`),
      networkAccess: NetworkAccess.DISABLED,
      environment: {},
      sandbox: {},
      configuration: {},
      ...profile,
    });
  }

  for (const path of PATHS) {
    const pathId = id(`path:${path.key}`);
    await em.save(LearningPathEntity, {
      id: pathId,
      title: path.title,
      description: path.description,
      difficulty: path.difficulty,
      status: path.status ?? PublicationStatus.PUBLISHED,
    });
    counts.paths++;

    for (const [c, course] of path.courses.entries()) {
      const courseId = id(`course:${path.key}:${c}`);
      await em.save(CourseEntity, {
        id: courseId,
        learningPathId: pathId,
        title: course.title,
        description: course.description,
        position: c,
        status: course.status ?? PublicationStatus.PUBLISHED,
      });
      counts.courses++;

      for (const [m, module] of course.modules.entries()) {
        const moduleKey = `${path.key}:${c}:${m}`;
        const moduleId = id(`module:${moduleKey}`);
        await em.save(ModuleEntity, {
          id: moduleId,
          courseId,
          title: module.title,
          description: module.description,
          position: m,
        });
        counts.modules++;

        for (const [l, lesson] of module.lessons.entries()) {
          await em.save(LessonEntity, {
            id: id(`lesson:${moduleKey}:${l}`),
            moduleId,
            title: lesson.title,
            content: lesson.content,
            contentType: LessonContentType.MARKDOWN,
            position: l,
            estimatedDuration: lesson.minutes,
          });
          counts.lessons++;
        }

        for (const [e, exercise] of (module.exercises ?? []).entries()) {
          const exerciseKey = `${moduleKey}:${e}`;
          const exerciseId = id(`exercise:${exerciseKey}`);
          await em.save(ExerciseEntity, {
            id: exerciseId,
            moduleId,
            lessonId:
              exercise.lesson === undefined
                ? null
                : id(`lesson:${moduleKey}:${exercise.lesson}`),
            title: exercise.title,
            description: exercise.description,
            instructions: exercise.instructions,
            inputDescription: exercise.inputDescription ?? null,
            outputDescription: exercise.outputDescription ?? null,
            samples: exercise.samples ?? [],
            difficulty: exercise.difficulty,
            exerciseType: exercise.type ?? ExerciseType.CODING,
            maxScore: exercise.maxScore ?? 100,
            timeLimit: exercise.timeLimit ?? null,
            memoryLimit: exercise.memoryLimit ?? null,
            position: e,
            status: exercise.status ?? PublicationStatus.PUBLISHED,
            visibility: exercise.visibility ?? ExerciseVisibility.PUBLIC,
          });
          counts.exercises++;

          for (const [i, language] of exercise.languages.entries()) {
            const languageId = id(
              `language:${exerciseKey}:${language.profile}`,
            );
            await em.save(ExerciseLanguageEntity, {
              id: languageId,
              exerciseId,
              executionProfileId: id(`profile:${language.profile}`),
              isDefault: i === 0,
              position: i,
            });
            await em.save(ExerciseFileEntity, {
              id: id(`file:${exerciseKey}:${language.profile}`),
              exerciseId,
              exerciseLanguageId: languageId,
              filePath: PROFILES[language.profile].entryPoint!,
              content: language.starter,
              language: FILE_LANGUAGE[language.profile],
              isEntryPoint: true,
              isRequired: true,
            });
          }
          for (const file of exercise.sharedFiles ?? []) {
            await em.save(ExerciseFileEntity, {
              id: id(`file:${exerciseKey}:shared:${file.path}`),
              exerciseId,
              exerciseLanguageId: null,
              filePath: file.path,
              content: file.content,
              language: 'markdown',
              isReadOnly: true,
            });
          }
        }
      }
    }
  }
}

const ago = (hours: number) => new Date(Date.now() - hours * 3600_000);

async function seedProgress(em: EntityManager, learner: string) {
  const enrollments: [string, EnrollmentStatus, number][] = [
    ['frontend', EnrollmentStatus.ACTIVE, 2],
    ['python', EnrollmentStatus.ACTIVE, 50],
    ['backend', EnrollmentStatus.DROPPED, 300],
  ];
  for (const [key, status, hours] of enrollments) {
    await em.upsert(
      EnrollmentEntity,
      {
        learnerReference: learner,
        learningPathId: id(`path:${key}`),
        status,
        enrolledAt: ago(hours + 72),
        lastActivityAt: ago(hours),
        completedAt: null,
      },
      ['learnerReference', 'learningPathId'],
    );
  }

  // [module key, lesson index, completed?, hours ago]
  const lessons: [string, number, boolean, number][] = [
    ['frontend:0:0', 0, true, 120],
    ['frontend:0:0', 1, true, 110],
    ['frontend:0:0', 2, true, 100],
    ['frontend:0:1', 0, true, 90],
    ['frontend:0:1', 1, true, 80],
    ['frontend:1:0', 0, true, 5],
    ['frontend:1:0', 1, false, 2],
    ['python:0:0', 0, true, 50],
  ];
  for (const [module, index, completed, hours] of lessons) {
    await em.upsert(
      LessonProgressEntity,
      {
        learnerReference: learner,
        lessonId: id(`lesson:${module}:${index}`),
        status: completed
          ? LessonProgressStatus.COMPLETED
          : LessonProgressStatus.IN_PROGRESS,
        startedAt: ago(hours + 1),
        completedAt: completed ? ago(hours) : null,
        lastAccessedAt: ago(hours),
      },
      ['learnerReference', 'lessonId'],
    );
  }

  // [exercise key, passed?, attempts, best score, hours ago]
  const exercises: [string, boolean, number, number, number][] = [
    ['frontend:1:0:0', true, 2, 10, 4],
    ['frontend:1:1:0', false, 3, 12, 3],
    ['python:0:0:0', true, 1, 10, 49],
  ];
  for (const [key, passed, attempts, score, hours] of exercises) {
    await em.upsert(
      ExerciseProgressEntity,
      {
        learnerReference: learner,
        exerciseId: id(`exercise:${key}`),
        status: passed
          ? ExerciseProgressStatus.PASSED
          : ExerciseProgressStatus.ATTEMPTED,
        attempts,
        bestScore: score,
        lastAttemptedAt: ago(hours),
        passedAt: passed ? ago(hours) : null,
      },
      ['learnerReference', 'exerciseId'],
    );
  }
}

async function main() {
  if (!['development', 'test'].includes(env)) {
    throw new Error(`Refusing to seed sample data with NODE_ENV "${env}"`);
  }
  const learner = process.argv
    .find((arg) => arg.startsWith('--learner='))
    ?.slice('--learner='.length);

  await dbConnection.initialize();
  try {
    await dbConnection.transaction(async (em) => {
      await seedContent(em);
      if (learner) await seedProgress(em, learner);
    });
    process.stdout.write(
      `Seeded ${counts.paths} paths, ${counts.courses} courses, ${counts.modules} modules, ` +
        `${counts.lessons} lessons, ${counts.exercises} exercises` +
        (learner ? `, and progress for learner ${learner}` : '') +
        '\n',
    );
  } finally {
    await dbConnection.destroy();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.stack : String(error)}\n`,
  );
  process.exit(1);
});
