import type { AuthUser } from '@/types/auth';

export type Learner = Pick<
  AuthUser,
  'id' | 'name' | 'avatarSeed' | 'avatarUrl'
>;

export function displayProfile(learner: Learner) {
  return {
    displayName: learner.name,
    avatarSeed: learner.avatarSeed,
    avatarUrl: learner.avatarUrl,
  };
}
