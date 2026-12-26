import {
  ContestParticipantStatus,
  ContestStatus,
} from '@/common/constants.common';
import {
  canCancel,
  canDelete,
  canDisqualify,
  canRotateInvite,
  canUnpublish,
  participantsLocked,
  reinstatedStatus,
} from './contest-transitions';

const { DRAFT, PUBLISHED, SCHEDULED, ACTIVE, ENDED, FINALIZED, CANCELLED } =
  ContestStatus;
const now = new Date('2026-06-01T12:00:00Z');
const later = new Date('2026-06-01T13:00:00Z');
const earlier = new Date('2026-06-01T11:00:00Z');
const contest = (status: ContestStatus, startAt = later) => ({
  status,
  startAt,
});

describe('contest transitions', () => {
  describe('unpublishing', () => {
    it.each([PUBLISHED, SCHEDULED])(
      'returns a %s contest to draft before it starts',
      (status) => {
        expect(canUnpublish(contest(status), now)).toBe(true);
      },
    );

    it.each([PUBLISHED, SCHEDULED])(
      'keeps a %s contest whose start time has passed',
      (status) => {
        expect(canUnpublish(contest(status, earlier), now)).toBe(false);
        expect(canUnpublish(contest(status, now), now)).toBe(false);
      },
    );

    it.each([DRAFT, ACTIVE, ENDED, FINALIZED, CANCELLED])(
      'never unpublishes a %s contest',
      (status) => {
        expect(canUnpublish(contest(status), now)).toBe(false);
      },
    );
  });

  describe('cancelling', () => {
    it('cancels a draft at any time', () => {
      expect(canCancel(contest(DRAFT, earlier), now)).toBe(true);
    });

    it.each([PUBLISHED, SCHEDULED])(
      'cancels a %s contest only before it starts',
      (status) => {
        expect(canCancel(contest(status), now)).toBe(true);
        expect(canCancel(contest(status, earlier), now)).toBe(false);
      },
    );

    it.each([ACTIVE, ENDED, FINALIZED, CANCELLED])(
      'never cancels a %s contest',
      (status) => {
        expect(canCancel(contest(status), now)).toBe(false);
      },
    );
  });

  it.each([
    [DRAFT, true],
    [CANCELLED, true],
    [PUBLISHED, false],
    [SCHEDULED, false],
    [ACTIVE, false],
    [ENDED, false],
    [FINALIZED, false],
  ])('deletes a %s contest: %s', (status, expected) => {
    expect(canDelete(status)).toBe(expected);
  });

  it.each([
    [DRAFT, true],
    [PUBLISHED, true],
    [SCHEDULED, true],
    [ACTIVE, true],
    [ENDED, false],
    [FINALIZED, false],
    [CANCELLED, false],
  ])('rotates the invite code of a %s contest: %s', (status, expected) => {
    expect(canRotateInvite(status)).toBe(expected);
  });

  it.each([
    [FINALIZED, true],
    [CANCELLED, true],
    [DRAFT, false],
    [PUBLISHED, false],
    [SCHEDULED, false],
    [ACTIVE, false],
    [ENDED, false],
  ])('locks the participants of a %s contest: %s', (status, expected) => {
    expect(participantsLocked(status)).toBe(expected);
  });

  describe('participants', () => {
    it.each([
      [ContestParticipantStatus.REGISTERED, true],
      [ContestParticipantStatus.ACTIVE, true],
      [ContestParticipantStatus.WITHDRAWN, false],
      [ContestParticipantStatus.DISQUALIFIED, false],
    ])('disqualifies a %s participant: %s', (status, expected) => {
      expect(canDisqualify(status)).toBe(expected);
    });

    it('reinstates a participant as active once they had submitted', () => {
      expect(reinstatedStatus(true)).toBe(ContestParticipantStatus.ACTIVE);
      expect(reinstatedStatus(false)).toBe(ContestParticipantStatus.REGISTERED);
    });
  });
});
