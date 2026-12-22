import { Inject, Injectable } from '@nestjs/common';

import { ExecutionProvider } from '@/common/constants.common';
import {
  EXECUTION_PROVIDERS,
  type ExecutionProviderAdapter,
} from './execution-provider';
import {
  ExecutionProviderError,
  ProviderErrorKind,
} from './execution-provider.error';

@Injectable()
export class ExecutionProviderRegistry {
  private readonly adapters = new Map<
    ExecutionProvider,
    ExecutionProviderAdapter
  >();

  constructor(
    @Inject(EXECUTION_PROVIDERS)
    adapters: ExecutionProviderAdapter[],
  ) {
    for (const adapter of adapters) {
      if (this.adapters.has(adapter.name)) {
        throw new Error(
          `Execution provider "${adapter.name}" is registered twice`,
        );
      }
      this.adapters.set(adapter.name, adapter);
    }
  }

  get(name: ExecutionProvider) {
    const adapter = this.adapters.get(name);

    if (!adapter) {
      throw new ExecutionProviderError(
        name,
        ProviderErrorKind.UNSUPPORTED,
        `Execution provider "${name}" is not available`,
      );
    }

    return adapter;
  }

  supports(name: ExecutionProvider) {
    return this.adapters.has(name);
  }
}
