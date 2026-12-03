import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeIndexAtomically } from './generate.js';

describe('atomic index generation', () => {
  it('leaves the previous validated asset unchanged when staged bytes are invalid', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-index-'));
    const output = join(dir, 'index.json');
    await writeFile(output, '{"previous":true}\n');
    await expect(writeIndexAtomically(output, '{"schemaVersion":2}\n')).rejects.toThrow();
    expect(await readFile(output, 'utf8')).toBe('{"previous":true}\n');
  });
});
