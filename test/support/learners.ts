import type { Learner } from '@/modules/contests/contest-learner';

export function asLearner(id: string, name = `Learner ${id}`): Learner {
  return { id, name, avatarSeed: id, avatarUrl: null };
}
