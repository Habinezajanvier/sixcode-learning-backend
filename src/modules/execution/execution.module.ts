import { Module } from '@nestjs/common';

import { EXECUTION_PROVIDERS } from './execution-provider';
import { ExecutionProviderRegistry } from './execution-provider.registry';

@Module({
  providers: [
    { provide: EXECUTION_PROVIDERS, useValue: [] },
    ExecutionProviderRegistry,
  ],
  exports: [ExecutionProviderRegistry],
})
export class ExecutionModule {}
