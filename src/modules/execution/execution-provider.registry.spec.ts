import {
  ExecutionFailureReason,
  ExecutionProvider,
} from '@/common/constants.common';
import { FakeExecutionProvider } from '../../../test/support/execution';
import {
  ExecutionProviderError,
  ProviderErrorKind,
} from './execution-provider.error';
import { ExecutionProviderRegistry } from './execution-provider.registry';

describe('ExecutionProviderRegistry', () => {
  it('returns the adapter registered for a provider', () => {
    const judge0 = new FakeExecutionProvider();
    const registry = new ExecutionProviderRegistry([judge0]);

    expect(registry.get(ExecutionProvider.JUDGE0)).toBe(judge0);
    expect(registry.supports(ExecutionProvider.JUDGE0)).toBe(true);
    expect(registry.supports(ExecutionProvider.BROWSER)).toBe(false);
  });

  it('refuses a provider that is not available, without retrying', () => {
    const registry = new ExecutionProviderRegistry([]);

    expect(() => registry.get(ExecutionProvider.JUDGE0)).toThrow(
      expect.objectContaining({
        kind: ProviderErrorKind.UNSUPPORTED,
        retryable: false,
      }),
    );
  });

  it('refuses two adapters for the same provider', () => {
    expect(
      () =>
        new ExecutionProviderRegistry([
          new FakeExecutionProvider(),
          new FakeExecutionProvider(),
        ]),
    ).toThrow('Execution provider "judge0" is registered twice');
  });
});

describe('ExecutionProviderError', () => {
  const error = (kind: ProviderErrorKind) =>
    new ExecutionProviderError(ExecutionProvider.JUDGE0, kind, 'failed');

  it.each([
    [ProviderErrorKind.UNAVAILABLE, true],
    [ProviderErrorKind.RATE_LIMITED, true],
    [ProviderErrorKind.TIMEOUT, true],
    [ProviderErrorKind.ENGINE_FAILURE, true],
    [ProviderErrorKind.NOT_FOUND, false],
    [ProviderErrorKind.REJECTED, false],
    [ProviderErrorKind.UNSUPPORTED, false],
    [ProviderErrorKind.INVALID_RESPONSE, false],
  ])('treats %s as retryable: %s', (kind, retryable) => {
    expect(error(kind).retryable).toBe(retryable);
  });

  it('reports timeouts as infrastructure timeouts', () => {
    expect(error(ProviderErrorKind.TIMEOUT).failureReason).toBe(
      ExecutionFailureReason.INFRASTRUCTURE_TIMEOUT,
    );
    expect(error(ProviderErrorKind.UNAVAILABLE).failureReason).toBe(
      ExecutionFailureReason.PROVIDER_ERROR,
    );
  });
});
