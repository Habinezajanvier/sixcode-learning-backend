import { BadRequestException } from '@nestjs/common';
import type { Repository } from 'typeorm';

import { ExecutionProvider } from '@/common/constants.common';
import type { ExecutionProfileEntity } from '@/database/models/execution.models';
import { executionSettings } from '../../../test/support/execution';
import type { ExecutionProviderAdapter } from '../execution/execution-provider';
import {
  ExecutionProviderError,
  ProviderErrorKind,
} from '../execution/execution-provider.error';
import { ExecutionProviderRegistry } from '../execution/execution-provider.registry';
import type { CreateExecutionProfileDto } from './dto/create-execution-profile.dto';
import { ExecutionProfilesService } from './execution-profiles.service';

const dto = {
  name: 'Python',
  ...executionSettings(),
} as unknown as CreateExecutionProfileDto;

describe('ExecutionProfilesService', () => {
  let checkLimits: jest.Mock<Promise<string[]>>;
  let saved: unknown[];
  let service: ExecutionProfilesService;

  beforeEach(() => {
    checkLimits = jest.fn().mockResolvedValue([]);
    saved = [];
    const repo = {
      create: (value: object) => ({ ...value }),
      save: (value: object) => {
        saved.push(value);
        return Promise.resolve(value);
      },
    } as unknown as Repository<ExecutionProfileEntity>;
    const adapter = {
      name: ExecutionProvider.JUDGE0,
      checkLimits,
    } as unknown as ExecutionProviderAdapter;

    service = new ExecutionProfilesService(
      repo,
      new ExecutionProviderRegistry([adapter]),
    );
  });

  it('saves a profile within the provider limits', async () => {
    await service.create(dto);

    expect(checkLimits).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: dto.timeout }),
    );
    expect(saved).toHaveLength(1);
  });

  it('refuses a profile above the provider limits', async () => {
    checkLimits.mockResolvedValue([
      'timeout must be at most 20000 ms on this Judge0',
    ]);

    const error = await service.create(dto).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({
      message: ['timeout must be at most 20000 ms on this Judge0'],
    });
    expect(saved).toEqual([]);
  });

  it('saves the profile when the provider cannot be reached', async () => {
    checkLimits.mockRejectedValue(
      new ExecutionProviderError(
        ExecutionProvider.JUDGE0,
        ProviderErrorKind.UNAVAILABLE,
        'Judge0 is unreachable',
      ),
    );

    await service.create(dto);

    expect(saved).toHaveLength(1);
  });
});
