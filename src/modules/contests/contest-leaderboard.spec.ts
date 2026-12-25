import {
  ContestStatus,
  LeaderboardVisibility,
} from '@/common/constants.common';
import { LeaderboardScope, leaderboardScope } from './contest-leaderboard';

const now = new Date('2026-06-01T12:00:00Z');
const contest = (
  leaderboardVisibility: LeaderboardVisibility,
  status = ContestStatus.ACTIVE,
  endAt = new Date('2026-06-01T13:00:00Z'),
) => ({
  status,
  leaderboardVisibility,
  startAt: new Date('2026-06-01T11:00:00Z'),
  endAt,
  registrationEndAt: null,
});

describe('leaderboardScope', () => {
  it('shows staff the whole board whatever the setting', () => {
    for (const visibility of Object.values(LeaderboardVisibility)) {
      expect(leaderboardScope(contest(visibility), true, now)).toBe(
        LeaderboardScope.STAFF,
      );
    }
  });

  it('shows a live board to learners at any time', () => {
    expect(
      leaderboardScope(contest(LeaderboardVisibility.LIVE), false, now),
    ).toBe(LeaderboardScope.FULL);
  });

  it('shows learners only their own standing until the contest ends', () => {
    expect(
      leaderboardScope(contest(LeaderboardVisibility.AFTER_END), false, now),
    ).toBe(LeaderboardScope.OWN);
  });

  it('reveals an after-end board once the end has passed, even before the status catches up', () => {
    const ended = contest(
      LeaderboardVisibility.AFTER_END,
      ContestStatus.ACTIVE,
      new Date('2026-06-01T12:00:00Z'),
    );
    expect(leaderboardScope(ended, false, now)).toBe(LeaderboardScope.FULL);
    expect(
      leaderboardScope(
        contest(LeaderboardVisibility.AFTER_END, ContestStatus.FINALIZED),
        false,
        now,
      ),
    ).toBe(LeaderboardScope.FULL);
  });

  it('never shows a hidden board to learners', () => {
    for (const status of [ContestStatus.ACTIVE, ContestStatus.FINALIZED]) {
      expect(
        leaderboardScope(
          contest(LeaderboardVisibility.HIDDEN, status),
          false,
          now,
        ),
      ).toBe(LeaderboardScope.OWN);
    }
  });
});
