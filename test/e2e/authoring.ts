import type { Client } from './stack';

interface Created {
  id: string;
}

async function create(
  pending: Promise<{ status: number; body: unknown }>,
): Promise<string> {
  const response = await pending;
  if (response.status !== 201 && response.status !== 200) {
    throw new Error(
      `Setup request failed with ${response.status}: ${JSON.stringify(response.body)}`,
    );
  }

  return (response.body as { data: Created }).data.id;
}

export async function createCatalogue(academy: Client) {
  const learningPathId = await create(
    academy.post('/learning-paths', {
      title: 'Programming basics',
      difficulty: 'beginner',
      status: 'published',
    }),
  );
  const courseId = await create(
    academy.post('/courses', {
      learningPathId,
      title: 'Strings',
      status: 'published',
    }),
  );
  const moduleId = await create(
    academy.post('/modules', { courseId, title: 'Reversing' }),
  );
  const executionProfileId = await create(
    academy.post('/execution-profiles', {
      name: 'Python 3',
      runtimeType: 'container',
      provider: 'judge0',
      language: 'python',
      providerLanguageKey: '71',
      executionMode: 'batch',
      entryPoint: 'main.py',
      timeLimit: 5000,
      timeout: 15000,
      memoryLimit: 500,
      cpuLimit: 1000,
      maxRetries: 1,
    }),
  );

  return { learningPathId, moduleId, executionProfileId };
}

export async function createExercise(
  academy: Client,
  catalogue: Awaited<ReturnType<typeof createCatalogue>>,
  options: {
    title: string;
    requiresManualReview?: boolean;
    visibility?: 'public' | 'contest_only';
  },
) {
  const assessmentProfileId = await create(
    academy.post('/assessment-profiles', {
      name: `${options.title} checks`,
      assessmentType: 'output_match',
      comparison: { mode: 'trimmed', caseSensitive: true },
      passingPercentage: 100,
      feedbackVisibility: 'detailed',
      requiresManualReview: options.requiresManualReview ?? false,
    }),
  );
  for (const [position, test] of [
    { title: 'Reverses a word', input: 'hello', expectedOutput: 'olleh' },
    {
      title: 'Hidden check',
      input: 'secret',
      expectedOutput: 'terces',
      isHidden: true,
    },
  ].entries()) {
    await create(
      academy.post(`/assessment-profiles/${assessmentProfileId}/test-cases`, {
        testType: 'output',
        position,
        ...test,
      }),
    );
  }

  const exerciseId = await create(
    academy.post('/exercises', {
      moduleId: catalogue.moduleId,
      title: options.title,
      instructions: 'Print the line you read, reversed.',
      difficulty: 'beginner',
      assessmentProfileId,
      maxScore: 10,
      visibility: options.visibility ?? 'public',
    }),
  );
  await create(
    academy.post(`/exercises/${exerciseId}/languages`, {
      executionProfileId: catalogue.executionProfileId,
      isDefault: true,
    }),
  );
  await create(
    academy.patch(`/exercises/${exerciseId}`, { status: 'published' }),
  );

  return exerciseId;
}

export const REVERSE = [{ path: 'main.py', content: 'print(input()[::-1])' }];
export const ECHO = [{ path: 'main.py', content: 'print(input())' }];
export const SLOW = [
  {
    path: 'main.py',
    content: 'import time\ntime.sleep(30)\nprint(input()[::-1])',
  },
];
