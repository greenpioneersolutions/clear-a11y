import { createVeraPdfValidator, startFailure, veraPdfArgs } from './verapdf.js';

describe('veraPdfArgs', () => {
  it('uses the built-in PDF/UA-1 profile and JSON output by default', () => {
    expect(veraPdfArgs(['/tmp/a.pdf', '/tmp/b.pdf'])).toEqual([
      '--flavour',
      'ua1',
      '--format',
      'json',
      '--maxfailuresdisplayed',
      '20',
      '--',
      '/tmp/a.pdf',
      '/tmp/b.pdf',
    ]);
  });

  it('uses a profile file instead when one is configured', () => {
    expect(veraPdfArgs(['a.pdf'], 'profiles/WCAG-2-2-Machine.xml').slice(0, 2)).toEqual([
      '--profile',
      'profiles/WCAG-2-2-Machine.xml',
    ]);
  });
});

describe('startFailure', () => {
  it('says how to install veraPDF when the command is missing', () => {
    expect(startFailure({ code: null, stdout: '', stderr: '', notFound: true }, 'verapdf')).toMatch(
      /veraPDF not found \("verapdf"\)\. Install it from https:\/\/verapdf\.org\/software\/ .*pdf\.verapdf/,
    );
  });

  it('says Java is missing when the launcher cannot find it', () => {
    expect(
      startFailure(
        { code: 1, stdout: '', stderr: 'Unable to locate a Java Runtime.' },
        '/opt/verapdf/verapdf',
      ),
    ).toBe('veraPDF needs Java 11 or later, and Java was not found');
  });

  it('quotes the first line of anything else', () => {
    expect(startFailure({ code: 2, stdout: 'boom\nmore', stderr: '' }, 'verapdf')).toBe(
      'veraPDF did not start ("verapdf" exited with 2: boom)',
    );
  });
});

describe('createVeraPdfValidator', () => {
  it('is unavailable, with a reason, when the command does not exist', async () => {
    const v = createVeraPdfValidator({ command: 'clear-a11y-no-such-verapdf' });
    await expect(v.available()).resolves.toEqual({
      ok: false,
      reason: expect.stringMatching(/^veraPDF not found/),
    });
  });

  it('is unavailable when the command is not veraPDF', async () => {
    const v = createVeraPdfValidator({ command: process.execPath });
    const status = await v.available();
    expect(status.ok).toBe(false);
  });

  it('validates nothing without files', async () => {
    await expect(createVeraPdfValidator({ command: 'nope' }).validate([])).resolves.toEqual([]);
  });
});
