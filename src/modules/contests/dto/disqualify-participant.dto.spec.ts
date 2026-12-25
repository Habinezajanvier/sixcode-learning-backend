import { ValidationPipe } from '@nestjs/common';

import { DisqualifyParticipantDto } from './disqualify-participant.dto';

const parse = (body: Record<string, unknown>) =>
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }).transform(body, { type: 'body', metatype: DisqualifyParticipantDto });

describe('DisqualifyParticipantDto', () => {
  it('trims the reason', async () => {
    await expect(parse({ reason: '  Shared answers ' })).resolves.toEqual({
      reason: 'Shared answers',
    });
  });

  it.each([{}, { reason: '   ' }, { reason: 'x'.repeat(1001) }])(
    'rejects %j',
    async (body) => {
      await expect(parse(body)).rejects.toThrow();
    },
  );
});
