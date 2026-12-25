import { ContestStatus } from '@/common/constants.common';
import {
  clockStart,
  participantDeadline,
  scheduledStatus,
  scheduleErrors,
} from './contest-schedule';

const startAt = new Date('2026-01-01T09:00:00Z');
const endAt = new Date('2026-01-01T12:00:00Z');
const schedule = {
  startAt,
  endAt,
  registrationStartAt: null,
  registrationEndAt: null,
  durationMinutes: null,
};

describe('scheduleErrors', () => {
  it('accepts a valid schedule', () => {
    expect(scheduleErrors(schedule)).toEqual([]);
  });

  it('requires the contest to start before it ends', () => {
    expect(scheduleErrors({ ...schedule, endAt: startAt })).toEqual([
      'startAt must be before endAt',
    ]);
  });

  it('requires registration to open before it closes and close by the end', () => {
    expect(
      scheduleErrors({
        ...schedule,
        registrationStartAt: endAt,
        registrationEndAt: new Date('2026-01-01T13:00:00Z'),
      }),
    ).toEqual(['registrationEndAt must not be after endAt']);
    expect(
      scheduleErrors({
        ...schedule,
        registrationStartAt: endAt,
        registrationEndAt: startAt,
      }),
    ).toEqual(['registrationStartAt must be before registrationEndAt']);
  });

  it('accepts a duration that fills the whole window', () => {
    expect(scheduleErrors({ ...schedule, durationMinutes: 180 })).toEqual([]);
  });

  it('rejects a duration longer than the window', () => {
    expect(scheduleErrors({ ...schedule, durationMinutes: 181 })).toEqual([
      'durationMinutes must fit between startAt and endAt',
    ]);
  });
});

describe('participantDeadline', () => {
  it('ends with the contest when there is no personal duration', () => {
    expect(
      participantDeadline({ endAt, durationMinutes: null }, startAt),
    ).toEqual(endAt);
  });

  it('adds the duration to the participant start', () => {
    expect(
      participantDeadline(
        { endAt, durationMinutes: 45 },
        new Date('2026-01-01T10:00:00Z'),
      ),
    ).toEqual(new Date('2026-01-01T10:45:00Z'));
  });

  it('never runs past the contest end', () => {
    expect(
      participantDeadline(
        { endAt, durationMinutes: 45 },
        new Date('2026-01-01T11:30:00Z'),
      ),
    ).toEqual(endAt);
  });
});

describe('clockStart', () => {
  const contest = { startAt, endAt };

  it('starts at the contest start for early registrations', () => {
    expect(clockStart(contest, new Date('2026-01-01T08:00:00Z'))).toEqual(
      startAt,
    );
  });

  it('starts at registration for late registrations', () => {
    const registeredAt = new Date('2026-01-01T10:15:00Z');

    expect(clockStart(contest, registeredAt)).toEqual(registeredAt);
  });

  it('never starts after the contest end', () => {
    expect(clockStart(contest, new Date('2026-01-01T13:00:00Z'))).toEqual(
      endAt,
    );
  });
});

describe('scheduledStatus', () => {
  const contest = {
    status: ContestStatus.PUBLISHED,
    startAt,
    endAt,
    registrationEndAt: new Date('2026-01-01T08:00:00Z'),
  };
  const at = (time: string) => new Date(`2026-01-01T${time}Z`);

  it.each([
    ['07:59:59', ContestStatus.PUBLISHED],
    ['08:00:00', ContestStatus.SCHEDULED],
    ['09:00:00', ContestStatus.ACTIVE],
    ['11:59:59', ContestStatus.ACTIVE],
    ['12:00:00', ContestStatus.ENDED],
  ])('is %s → %s', (time, status) => {
    expect(scheduledStatus(contest, at(time))).toBe(status);
  });

  it('stays published until the start when registration stays open', () => {
    expect(
      scheduledStatus({ ...contest, registrationEndAt: null }, at('08:30:00')),
    ).toBe(ContestStatus.PUBLISHED);
  });

  it('stays active while registration is still open after the start', () => {
    expect(
      scheduledStatus(
        { ...contest, registrationEndAt: at('10:00:00') },
        at('09:30:00'),
      ),
    ).toBe(ContestStatus.ACTIVE);
  });

  it.each([
    ContestStatus.DRAFT,
    ContestStatus.CANCELLED,
    ContestStatus.ENDED,
    ContestStatus.FINALIZED,
  ])('leaves a %s contest alone', (status) => {
    expect(scheduledStatus({ ...contest, status }, at('10:00:00'))).toBe(
      status,
    );
  });
});
