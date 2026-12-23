import { execFileSync } from 'child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { createZip } from './zip';

describe('createZip', () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'zip-spec-'));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('writes an archive that standard tools can read', () => {
    const archive = join(dir, 'project.zip');
    writeFileSync(
      archive,
      createZip([
        { path: 'main.py', content: 'print("héllo")\n' },
        { path: 'lib/util.py', content: '' },
        { path: 'data.bin', content: Buffer.from([0, 1, 2, 255]) },
      ]),
    );

    expect(
      execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8' })
        .trim()
        .split('\n'),
    ).toEqual(['main.py', 'lib/util.py', 'data.bin']);
    expect(
      execFileSync('unzip', ['-p', archive, 'main.py'], { encoding: 'utf8' }),
    ).toBe('print("héllo")\n');
    expect(execFileSync('unzip', ['-p', archive, 'data.bin'])).toEqual(
      Buffer.from([0, 1, 2, 255]),
    );
    expect(() => execFileSync('unzip', ['-tq', archive])).not.toThrow();
  });

  it('writes an empty archive', () => {
    expect(createZip([])).toHaveLength(22);
  });
});
