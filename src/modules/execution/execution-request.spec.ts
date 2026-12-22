import { executionSettings } from '../../../test/support/execution';
import { InvalidExecutionRequestError } from './execution-provider.error';
import {
  buildExecutionRequest,
  executionRequestErrors,
} from './execution-request';

const settings = executionSettings();
const main = { path: 'main.py', content: 'print(input())' };

describe('executionRequestErrors', () => {
  it('accepts a valid project', () => {
    expect(
      executionRequestErrors(settings, [
        main,
        { path: 'lib/util.py', content: '' },
      ]),
    ).toEqual([]);
  });

  it('requires at least one file', () => {
    expect(
      executionRequestErrors(executionSettings({ entryPoint: null }), []),
    ).toEqual(['At least one source file is required']);
  });

  it.each([
    ['/etc/passwd', 'must be a relative path'],
    ['../secret.py', 'must stay inside the project'],
    ['lib/../../secret.py', 'must stay inside the project'],
    ['lib/', 'must name a file'],
    ['lib\\util.py', 'contains forbidden characters'],
    ['', 'is not a valid path'],
  ])('rejects the path %j', (path, problem) => {
    expect(
      executionRequestErrors(settings, [main, { path, content: '' }]),
    ).toEqual([`"${path}" ${problem}`]);
  });

  it('rejects the same file submitted twice', () => {
    expect(
      executionRequestErrors(settings, [main, { ...main, path: './main.py' }]),
    ).toEqual(['"./main.py" is submitted more than once']);
  });

  it('enforces the source size limit in bytes', () => {
    const limited = executionSettings({ maxSourceSize: 10 });

    expect(
      executionRequestErrors(limited, [
        { path: 'main.py', content: 'é'.repeat(6) },
      ]),
    ).toEqual(['The source is 12 bytes; the limit is 10']);
  });

  it('requires the entry point', () => {
    expect(
      executionRequestErrors(settings, [{ path: 'app.py', content: '' }]),
    ).toEqual(['The entry point "main.py" is missing']);
  });

  it('limits the program input', () => {
    expect(
      executionRequestErrors(
        executionSettings({ maxSourceSize: 20 }),
        [main],
        'x'.repeat(21),
      ),
    ).toEqual(['The program input is too large']);
  });
});

describe('buildExecutionRequest', () => {
  it('builds the request for a valid submission', () => {
    expect(buildExecutionRequest('job-1', settings, [main], 'hi')).toEqual({
      correlationId: 'job-1',
      settings,
      files: [main],
      stdin: 'hi',
    });
  });

  it('reports every problem with an invalid submission', () => {
    const build = () =>
      buildExecutionRequest('job-1', settings, [
        { path: '../x.py', content: '' },
      ]);

    expect(build).toThrow(InvalidExecutionRequestError);
    expect(build).toThrow(
      '"../x.py" must stay inside the project; The entry point "main.py" is missing',
    );
  });
});
