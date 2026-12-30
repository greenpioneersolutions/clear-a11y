import { mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseFlow, RECORDER_LIMITS } from '@clear-a11y/core';
import { defaultFlowPath, readRecordingFile, samePath } from './flow.js';
import { run } from './program.js';

const PASSWORD = 'correct-horse-battery-staple';

const recording = (extra: unknown[] = []) => ({
  title: 'Sign in',
  steps: [
    { type: 'setViewport', width: 1280, height: 800 },
    { type: 'navigate', url: 'https://shop.example.test/sign-in' },
    {
      type: 'change',
      value: 'reader@example.test',
      selectors: [['aria/Email'], ['#email']],
      target: 'main',
    },
    {
      type: 'change',
      value: PASSWORD,
      selectors: [['aria/Password'], ['#password']],
      target: 'main',
    },
    {
      type: 'click',
      selectors: [['aria/Sign in[role="button"]']],
      target: 'main',
      offsetX: 1,
      offsetY: 1,
      assertedEvents: [{ type: 'navigation', url: 'https://shop.example.test/account' }],
    },
    ...extra,
  ],
});

async function setup(rec: unknown = recording()) {
  const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-flow-'));
  await writeFile(join(dir, 'sign-in.json'), typeof rec === 'string' ? rec : JSON.stringify(rec));
  const out: string[] = [];
  const err: string[] = [];
  const io = {
    out: (t: string) => out.push(t),
    err: (t: string) => err.push(t),
    setExitCode: () => undefined,
    cwd: dir,
  };
  const exec = async (argv: string[]) => run(argv, io);
  return { dir, out, err, exec };
}

describe('clear-a11y flow import', () => {
  it('writes <recording>.flow.json beside the recording, with placeholders and no typed text', async () => {
    const { dir, out, exec } = await setup();
    expect(await exec(['flow', 'import', 'sign-in.json'])).toBe(0);
    const text = await readFile(join(dir, 'sign-in.flow.json'), 'utf-8');
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain('reader@example.test');
    expect(text).toContain('${secret:password}');
    expect(parseFlow(text).ok).toBe(true);
    const printed = out.join('');
    expect(printed).toContain('Wrote ');
    expect(printed).toContain('Typed text was not copied');
    expect(printed).toContain('Read the flow before you run it');
    expect(printed).not.toContain(PASSWORD);
  });

  it('is also called flow convert, and takes --out and --id', async () => {
    const { dir, exec } = await setup();
    expect(
      await exec([
        'flow',
        'convert',
        'sign-in.json',
        '-o',
        'flows/../shop.flow.json',
        '--id',
        'shop',
      ]),
    ).toBe(0);
    const flow = JSON.parse(await readFile(join(dir, 'shop.flow.json'), 'utf-8'));
    expect(flow.id).toBe('shop');
    expect(JSON.stringify(flow)).not.toContain(PASSWORD);
  });

  it('has no option that keeps typed text', async () => {
    const { exec } = await setup();
    expect(await exec(['flow', 'import', 'sign-in.json', '--keep-text'])).not.toBe(0);
  });

  it('refuses to overwrite a file without --force', async () => {
    const { dir, err, exec } = await setup();
    await writeFile(join(dir, 'sign-in.flow.json'), 'keep me');
    expect(await exec(['flow', 'import', 'sign-in.json'])).toBe(2);
    expect(err.join('')).toContain('already exists');
    expect(await readFile(join(dir, 'sign-in.flow.json'), 'utf-8')).toBe('keep me');
    expect(await exec(['flow', 'import', 'sign-in.json', '--force'])).toBe(0);
  });

  it('exits 1 when TODO steps are left, and still writes the file for review', async () => {
    const { dir, out, exec } = await setup(
      recording([{ type: 'customStep', name: 'x', parameters: {} }]),
    );
    expect(await exec(['flow', 'import', 'sign-in.json'])).toBe(1);
    expect(out.join('')).toContain('1 TODO step');
    const text = await readFile(join(dir, 'sign-in.flow.json'), 'utf-8');
    expect(parseFlow(text).ok).toBe(false);
  });

  it('refuses a recording over the size limit before reading it', async () => {
    const { err, exec } = await setup('x'.repeat(RECORDER_LIMITS.maxBytes + 1));
    expect(await exec(['flow', 'import', 'sign-in.json'])).toBe(2);
    expect(err.join('')).toContain('larger than');
  });

  it('refuses a file that is not a Recorder export', async () => {
    const { err, exec } = await setup({ hello: 'world' });
    expect(await exec(['flow', 'import', 'sign-in.json'])).toBe(2);
    expect(err.join('')).toContain('not a Chrome DevTools Recorder export');
  });

  it('refuses a bad --id', async () => {
    const { exec } = await setup();
    expect(await exec(['flow', 'import', 'sign-in.json', '--id', 'no spaces'])).not.toBe(0);
  });
});

describe('readRecordingFile and samePath', () => {
  it('reads a file up to the limit through one handle and refuses one over it', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-flow-read-'));
    await writeFile(join(dir, 'ok.json'), '{"steps":[]}');
    await writeFile(join(dir, 'big.json'), 'x'.repeat(RECORDER_LIMITS.maxBytes + 1));
    expect(await readRecordingFile(join(dir, 'ok.json'), 'ok.json')).toBe('{"steps":[]}');
    await expect(readRecordingFile(join(dir, 'big.json'), 'big.json')).rejects.toThrow(
      /larger than/,
    );
    await expect(readRecordingFile(dir, 'dir')).rejects.toThrow(/not a file/);
  });

  it('sees the recording behind a symbolic link or a roundabout path', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-flow-same-'));
    await writeFile(join(dir, 'rec.json'), '{}');
    await symlink(join(dir, 'rec.json'), join(dir, 'link.json'));
    expect(await samePath(join(dir, 'rec.json'), join(dir, 'link.json'))).toBe(true);
    expect(await samePath(join(dir, 'rec.json'), join(dir, 'other.flow.json'))).toBe(false);
    expect(await samePath(join(dir, 'rec.json'), `${dir}/sub/../rec.json`)).toBe(true);
    // A folder reached through a symbolic link, with an output that doesn't exist yet.
    await symlink(dir, `${dir}-alias`);
    expect(await samePath(join(dir, 'rec.json'), join(`${dir}-alias`, 'rec.json'))).toBe(true);
    expect(await samePath(join(dir, 'rec.json'), join(`${dir}-alias`, 'new.flow.json'))).toBe(
      false,
    );
  });

  it('refuses an --out that is the recording', async () => {
    const { err, exec } = await setup();
    expect(await exec(['flow', 'import', 'sign-in.json', '-o', 'sub/../sign-in.json'])).toBe(2);
    expect(err.join('')).toContain('overwrite the recording');
  });
});

describe('defaultFlowPath', () => {
  it('puts the flow beside the recording', () => {
    expect(defaultFlowPath('/a/b/checkout.json')).toBe('/a/b/checkout.flow.json');
    expect(defaultFlowPath('/a/b/checkout.JSON')).toBe('/a/b/checkout.flow.json');
    expect(defaultFlowPath('/a/b/recording')).toBe('/a/b/recording.flow.json');
  });
});
