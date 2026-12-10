import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfigFile } from './config-file.js';

describe('readConfigFile', () => {
  it('reads a JSON config file as config input', async () => {
    const file = join(await mkdtemp(join(tmpdir(), 'clear-a11y-config-')), 'c.json');
    await writeFile(file, JSON.stringify({ analytics: { endpoint: 'https://a.example/runs' } }));
    expect(await readConfigFile(file)).toEqual({
      analytics: { endpoint: 'https://a.example/runs' },
    });
  });

  it('rejects a missing file and invalid JSON', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-config-'));
    await expect(readConfigFile(join(dir, 'missing.json'))).rejects.toThrow();
    await writeFile(join(dir, 'bad.json'), '{ nope');
    await expect(readConfigFile(join(dir, 'bad.json'))).rejects.toThrow(SyntaxError);
  });
});
