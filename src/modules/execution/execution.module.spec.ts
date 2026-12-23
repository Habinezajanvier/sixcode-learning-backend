import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';

import { ExecutionProvider } from '@/common/constants.common';
import { ExecutionProviderRegistry } from './execution-provider.registry';
import { ExecutionModule } from './execution.module';
import { Judge0Adapter } from './judge0/judge0.adapter';

describe('ExecutionModule', () => {
  it('registers the Judge0 adapter', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
        ExecutionModule,
      ],
    }).compile();

    const registry = moduleRef.get(ExecutionProviderRegistry);

    expect(registry.get(ExecutionProvider.JUDGE0)).toBeInstanceOf(
      Judge0Adapter,
    );
    expect(registry.supports(ExecutionProvider.BROWSER)).toBe(false);
  });
});
