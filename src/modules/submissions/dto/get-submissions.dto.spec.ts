import { ValidationPipe } from '@nestjs/common';

import { GetLearnerSubmissionsDto } from './get-learner-submissions.dto';
import { GetSubmissionsDto } from './get-submissions.dto';

const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});

const parse = (
  query: Record<string, string | undefined>,
  metatype: unknown = GetSubmissionsDto,
) => pipe.transform(query, { type: 'query', metatype: metatype as never });

describe('GetSubmissionsDto', () => {
  it.each([
    ['true', true],
    ['false', false],
  ])('reads passed=%s as a boolean', async (value, passed) => {
    await expect(parse({ passed: value })).resolves.toMatchObject({ passed });
  });

  it('accepts a submission date range', async () => {
    await expect(
      parse({ from: '2026-06-01T00:00:00Z', to: '2026-06-02' }),
    ).resolves.toMatchObject({
      from: '2026-06-01T00:00:00Z',
      to: '2026-06-02',
    });
  });

  it.each([
    { passed: 'yes' },
    { from: 'yesterday' },
    { learnerReference: 'a' },
  ])('rejects %j', async (query) => {
    await expect(parse(query)).rejects.toThrow();
  });

  it('lets academy users filter by learner', async () => {
    await expect(
      parse({ learnerReference: 'learner-a' }, GetLearnerSubmissionsDto),
    ).resolves.toMatchObject({ learnerReference: 'learner-a' });
  });
});
