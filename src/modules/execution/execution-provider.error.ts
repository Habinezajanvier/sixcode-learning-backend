import {
  ExecutionFailureReason,
  ExecutionProvider,
} from '@/common/constants.common';

export enum ProviderErrorKind {
  UNAVAILABLE = 'unavailable',
  RATE_LIMITED = 'rate_limited',
  TIMEOUT = 'timeout',
  ENGINE_FAILURE = 'engine_failure',
  NOT_FOUND = 'not_found',
  REJECTED = 'rejected',
  UNSUPPORTED = 'unsupported',
  INVALID_RESPONSE = 'invalid_response',
}

const RETRYABLE = new Set([
  ProviderErrorKind.UNAVAILABLE,
  ProviderErrorKind.RATE_LIMITED,
  ProviderErrorKind.TIMEOUT,
  ProviderErrorKind.ENGINE_FAILURE,
]);

export class ExecutionProviderError extends Error {
  readonly retryable: boolean;

  constructor(
    readonly provider: ExecutionProvider,
    readonly kind: ProviderErrorKind,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'ExecutionProviderError';
    this.retryable = RETRYABLE.has(kind);
  }

  get failureReason() {
    return this.kind === ProviderErrorKind.TIMEOUT
      ? ExecutionFailureReason.INFRASTRUCTURE_TIMEOUT
      : ExecutionFailureReason.PROVIDER_ERROR;
  }
}

export class InvalidExecutionRequestError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join('; '));
    this.name = 'InvalidExecutionRequestError';
  }
}
