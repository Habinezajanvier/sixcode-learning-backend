import { ConfigService } from '@nestjs/config';

import { loadSubmissionSettings } from './submissions.config';

const load = (values: Record<string, unknown>) =>
  loadSubmissionSettings(new ConfigService(values));

describe('loadSubmissionSettings', () => {
  it('allows three running submissions per learner by default', () => {
    expect(load({})).toEqual({ maxActivePerLearner: 3 });
  });

  it('reads the limit', () => {
    expect(load({ SUBMISSIONS_MAX_ACTIVE_PER_LEARNER: '5' })).toEqual({
      maxActivePerLearner: 5,
    });
  });

  it('ignores a limit that is not a positive whole number', () => {
    for (const value of ['0', '-1', '2.5', 'many']) {
      expect(load({ SUBMISSIONS_MAX_ACTIVE_PER_LEARNER: value })).toEqual({
        maxActivePerLearner: 3,
      });
    }
  });
});
