import { PublicationStatus } from '@/common/constants.common';
import {
  type PublishableExercise,
  publicationErrors,
} from './contest-publication';

const now = new Date('2026-06-01T10:00:00Z');
const later = new Date('2026-06-02T10:00:00Z');
const ready: PublishableExercise = {
  title: 'Reverse',
  status: PublicationStatus.PUBLISHED,
  assessmentProfileId: 'profile',
  languageCount: 1,
};

describe('publicationErrors', () => {
  it('accepts a contest whose exercises are ready', () => {
    expect(publicationErrors(later, [ready], now)).toEqual([]);
  });

  it('requires at least one exercise and an end in the future', () => {
    expect(publicationErrors(now, [], now)).toEqual([
      'This contest has already ended',
      'A contest needs at least one exercise to be published',
    ]);
  });

  it('names every exercise that is not ready', () => {
    expect(
      publicationErrors(
        later,
        [
          ready,
          {
            title: 'Draft',
            status: PublicationStatus.DRAFT,
            assessmentProfileId: null,
            languageCount: 0,
          },
        ],
        now,
      ),
    ).toEqual([
      '"Draft" is not published',
      '"Draft" has no assessment profile',
      '"Draft" has no language to run submissions in',
    ]);
  });
});
