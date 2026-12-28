import request from 'supertest';

import {
  createCatalogue,
  createExercise,
  ECHO,
  REVERSE,
  SLOW,
} from './authoring';
import { LIVE_JUDGE0, type Stack, startStack, until } from './stack';

interface Envelope<T = Record<string, unknown>> {
  success: boolean;
  data: T;
}

type Submission = Record<string, unknown> & { id: string; status: string };

const data = <T = Record<string, unknown>>(response: { body: unknown }) =>
  (response.body as Envelope<T>).data;

describe('practice submissions (end to end)', () => {
  let stack: Stack;
  const ids: Record<string, string> = {};

  const submission = async (token: 'ada' | 'bob', id: string) =>
    data<Submission>(await stack.as(token).get(`/submissions/${id}`));

  const settled = (id: string, ...statuses: string[]) =>
    until(async () => {
      const current = await submission('ada', id);
      return statuses.includes(current.status) ? current : undefined;
    });

  const submit = async (exerciseId: string, source = REVERSE) => {
    const response = await stack
      .as('ada')
      .post('/submissions', { exerciseId, sourceSnapshot: source });
    expect(response.status).toBe(201);
    return data<Submission>(response);
  };

  beforeAll(async () => {
    stack = await startStack();
    const academy = stack.as('academy');
    const catalogue = await createCatalogue(academy);
    ids.learningPath = catalogue.learningPathId;
    ids.exercise = await createExercise(academy, catalogue, {
      title: 'Reverse a word',
    });
    ids.reviewed = await createExercise(academy, catalogue, {
      title: 'Reverse a word, reviewed',
      requiresManualReview: true,
    });
    await stack
      .as('ada')
      .post('/progress/enrollments', { learningPathId: ids.learningPath })
      .expect(201);
  });

  afterAll(async () => {
    await stack?.close();
  });

  it('runs, assesses and grades a correct submission', async () => {
    const created = await stack
      .as('ada')
      .post('/submissions', {
        exerciseId: ids.exercise,
        sourceSnapshot: REVERSE,
      })
      .set('Idempotency-Key', 'first-try')
      .expect(201);
    const { id } = data<Submission>(created);
    expect(data(created)).toMatchObject({ status: 'queued' });

    const repeated = await stack
      .as('ada')
      .post('/submissions', {
        exerciseId: ids.exercise,
        sourceSnapshot: REVERSE,
      })
      .set('Idempotency-Key', 'first-try')
      .expect(201);
    expect(data(repeated)).toMatchObject({ id });

    const graded = await settled(id, 'accepted', 'rejected', 'failed');
    expect(graded).toMatchObject({
      status: 'accepted',
      score: 10,
      maxScore: 10,
      passed: true,
    });

    const progress = data(
      await stack.as('ada').get(`/progress/exercises/${ids.exercise}`),
    );
    expect(progress).toMatchObject({ bestScore: 10 });
  });

  it('explains a wrong answer without revealing hidden tests', async () => {
    const { id } = await submit(ids.exercise, ECHO);

    const graded = await settled(id, 'accepted', 'rejected', 'failed');
    expect(graded).toMatchObject({
      status: 'rejected',
      score: 0,
      passed: false,
    });

    const [result] = data<Record<string, unknown>[]>(
      await stack.as('ada').get(`/submissions/${id}/results`),
    );
    const feedback = data(
      await stack
        .as('ada')
        .get(`/submissions/${id}/results/${result.id as string}`),
    );
    const text = JSON.stringify(feedback);

    expect(text).toContain('olleh');
    expect(text).not.toContain('terces');
    expect(text).not.toContain('secret');
  });

  it('stops a running submission when the learner cancels it', async () => {
    const { id } = await submit(ids.exercise, SLOW);
    await settled(id, 'running');

    await stack.as('ada').post(`/submissions/${id}/cancel`).expect(200);

    await expect(settled(id, 'cancelled')).resolves.toMatchObject({
      score: null,
    });
    if (!LIVE_JUDGE0) {
      await until(() => (stack.simulator.cancelled.length ? true : undefined));
    }
  });

  it('asks a learner to wait while too many of their submissions are running', async () => {
    const send = () =>
      stack.as('cy').post('/submissions', {
        exerciseId: ids.exercise,
        sourceSnapshot: SLOW,
      });
    const running: string[] = [];
    for (let i = 0; i < 3; i++) {
      running.push(data<Submission>(await send().expect(201)).id);
    }

    const refused = await send().expect(429);
    expect(JSON.stringify(refused.body)).toContain('Wait for one to finish');

    await stack.as('cy').post(`/submissions/${running[0]}/cancel`).expect(200);
    running[0] = data<Submission>(await send().expect(201)).id;

    for (const id of running) {
      await stack.as('cy').post(`/submissions/${id}/cancel`).expect(200);
    }
  });

  it('holds a reviewed exercise until an academy reviewer grades it', async () => {
    const { id } = await submit(ids.reviewed);
    await settled(id, 'awaiting_review');

    const reviews = data<{ id: string; submissionId: string }[]>(
      await stack.as('academy').get('/reviews?status=pending'),
    );
    const review = reviews.find((entry) => entry.submissionId === id)!;
    await stack
      .as('ada')
      .post(`/reviews/${review.id}/complete`, { awardedScore: 8 })
      .expect(403);

    await stack
      .as('academy')
      .post(`/reviews/${review.id}/complete`, {
        awardedScore: 8,
        comments: 'Clean solution',
      })
      .expect(200);

    await expect(settled(id, 'accepted', 'rejected')).resolves.toMatchObject({
      score: 8,
    });
  });

  it('keeps each learner to their own submissions', async () => {
    const { id } = await submit(ids.exercise);

    await stack.as('bob').get(`/submissions/${id}`).expect(404);
    const reviewed = data(
      await stack.as('academy').get(`/academy/submissions/${id}`).expect(200),
    );
    expect(reviewed).toMatchObject({ id, learnerReference: 'ada' });
  });

  it('refuses requests it cannot accept', async () => {
    await request(stack.app.getHttpServer())
      .post('/api/v1/submissions')
      .send({ exerciseId: ids.exercise, sourceSnapshot: REVERSE })
      .expect(401);
    await stack
      .as('ada')
      .post('/submissions', { sourceSnapshot: REVERSE })
      .expect(400);
    await stack
      .as('ada')
      .post('/submissions', {
        exerciseId: '00000000-0000-4000-8000-000000000000',
        sourceSnapshot: REVERSE,
      })
      .expect(404);
  });
});
