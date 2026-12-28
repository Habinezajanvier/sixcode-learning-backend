import { ExecutionProvider, ExecutionState } from '@/common/constants.common';
import type {
  ExecutionHandle,
  ExecutionProviderAdapter,
  ExecutionRequest,
} from '@/modules/execution/execution-provider';
import { providerResult } from '../support/execution';

const reverse = (text: string) => [...text].reverse().join('');

export class ProgramSimulator implements ExecutionProviderAdapter {
  readonly name = ExecutionProvider.JUDGE0;
  readonly cancelled: string[] = [];
  readonly discarded: string[] = [];
  private readonly runs = new Map<string, ExecutionRequest>();
  private count = 0;

  submit(request: ExecutionRequest): Promise<ExecutionHandle> {
    const reference = `sim-${++this.count}`;
    this.runs.set(reference, request);

    return Promise.resolve({ provider: this.name, reference });
  }

  status(handle: ExecutionHandle) {
    const sleeps = this.source(handle).includes('time.sleep');

    return Promise.resolve(
      sleeps && !this.cancelled.includes(handle.reference)
        ? ExecutionState.RUNNING
        : ExecutionState.FINISHED,
    );
  }

  result(handle: ExecutionHandle) {
    const request = this.runs.get(handle.reference)!;
    const source = this.source(handle);
    const stdin = request.stdin ?? '';
    const stdout = source.includes('[::-1]')
      ? `${reverse(stdin)}\n`
      : source.includes('print(input())')
        ? `${stdin}\n`
        : '\n';

    return Promise.resolve(
      providerResult({ stdout, providerReference: handle.reference }),
    );
  }

  cancel(handle: ExecutionHandle) {
    this.cancelled.push(handle.reference);
    return Promise.resolve();
  }

  discard(handle: ExecutionHandle) {
    this.discarded.push(handle.reference);
    this.runs.delete(handle.reference);
    return Promise.resolve();
  }

  private source(handle: ExecutionHandle) {
    const request = this.runs.get(handle.reference);
    return request?.files.map((file) => file.content).join('\n') ?? '';
  }
}
