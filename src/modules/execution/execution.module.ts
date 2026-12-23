import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { EXECUTION_PROVIDERS } from './execution-provider';
import { ExecutionProviderRegistry } from './execution-provider.registry';
import { Judge0Adapter } from './judge0/judge0.adapter';
import { Judge0Client } from './judge0/judge0.client';
import {
  JUDGE0_SETTINGS,
  type Judge0Settings,
  loadJudge0Settings,
} from './judge0/judge0.config';

@Module({
  providers: [
    {
      provide: JUDGE0_SETTINGS,
      inject: [ConfigService],
      useFactory: loadJudge0Settings,
    },
    {
      provide: EXECUTION_PROVIDERS,
      inject: [JUDGE0_SETTINGS],
      useFactory: (settings: Judge0Settings) => [
        new Judge0Adapter(new Judge0Client(settings), settings.languageCacheMs),
      ],
    },
    ExecutionProviderRegistry,
  ],
  exports: [ExecutionProviderRegistry],
})
export class ExecutionModule {}
