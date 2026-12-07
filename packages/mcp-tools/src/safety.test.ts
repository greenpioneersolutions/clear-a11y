import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  checkAppId,
  checkAppiumUrl,
  checkAppPath,
  checkDeepLink,
  checkRepoPath,
  checkUrl,
  InputError,
  MAX_APP_ID_LENGTH,
  parseAllowedOrigins,
} from './safety.js';

describe('checkUrl', () => {
  it('accepts http and https and normalizes', () => {
    expect(checkUrl('http://localhost:3000')).toBe('http://localhost:3000/');
    expect(checkUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
  });

  it.each([
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,hi',
    'ftp://x.org/',
    'chrome://settings',
  ])('rejects %s', (url) => {
    expect(() => checkUrl(url)).toThrow(/Only http\(s\) URLs/);
  });

  it('rejects relative URLs, credentials and huge input', () => {
    expect(() => checkUrl('/signup')).toThrow(/not an absolute URL/);
    expect(() => checkUrl('https://user:pw@example.com/')).toThrow(/credentials/);
    expect(() => checkUrl(`https://example.com/${'a'.repeat(3000)}`)).toThrow(/too long/);
    expect(() => checkUrl('nope')).toThrow(InputError);
  });

  it('enforces the origin allowlist', () => {
    const allowed = parseAllowedOrigins('http://localhost:*, https://*.example.com/,https://a.org');
    expect(checkUrl('http://localhost:5173/x', allowed)).toBe('http://localhost:5173/x');
    expect(checkUrl('https://staging.example.com/', allowed)).toBe('https://staging.example.com/');
    expect(checkUrl('https://a.org/page', allowed)).toBe('https://a.org/page');
    expect(() => checkUrl('https://evil.org/', allowed)).toThrow(/CLEAR_A11Y_ALLOWED_ORIGINS/);
    expect(() => checkUrl('https://a.org.evil.org/', allowed)).toThrow(/ALLOWED_ORIGINS/);
    expect(() => checkUrl('http://staging.example.com/', allowed)).toThrow(/ALLOWED_ORIGINS/);
  });

  it('allows any http(s) origin when the allowlist is empty', () => {
    expect(parseAllowedOrigins(undefined)).toEqual([]);
    expect(parseAllowedOrigins(' , ')).toEqual([]);
    expect(checkUrl('https://anything.test/', [])).toBe('https://anything.test/');
  });

  it('strips trailing slashes quickly, even from a long run of slashes', () => {
    const start = Date.now();
    const [pattern] = parseAllowedOrigins(`https://a.org${'/'.repeat(5_000)}x`);
    expect(pattern?.test('https://a.org')).toBe(false);
    expect(parseAllowedOrigins('https://a.org///')[0]?.test('https://a.org')).toBe(true);
    expect(Date.now() - start).toBeLessThan(500);
  });
});

describe('checkRepoPath', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-safety-'));
  writeFileSync(join(dir, 'file.txt'), 'x');
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('resolves existing directories, relative to cwd', async () => {
    expect(await checkRepoPath(dir)).toBe(dir);
    expect(await checkRepoPath('.', dir)).toBe(dir);
  });

  it('rejects missing paths, files and URLs', async () => {
    await expect(checkRepoPath(join(dir, 'missing'))).rejects.toThrow(/does not exist/);
    await expect(checkRepoPath(join(dir, 'file.txt'))).rejects.toThrow(/Not a directory/);
    await expect(checkRepoPath('https://github.com/a/b')).rejects.toThrow(/not a URL/);
    await expect(checkRepoPath('x'.repeat(2000))).rejects.toThrow(/too long/);
  });
});

describe('checkAppId', () => {
  it.each(['org.cleara11y.fixture', 'com.example.shop', 'com.my-company.App_2', 'a.b'])(
    'accepts %s',
    (id) => {
      expect(checkAppId(id)).toBe(id);
    },
  );

  it.each([
    'shop',
    '1com.example',
    '_com.example',
    'com..example',
    'com.example.',
    '.com.example',
    'com.example/../x',
    'com example.shop',
    'com.example;rm',
    'app://com.example',
    '',
  ])('rejects %j', (id) => {
    expect(() => checkAppId(id)).toThrow(InputError);
    expect(() => checkAppId(id)).toThrow(/not an app id/);
  });

  it('rejects ids that are too long', () => {
    const id = `com.${'a'.repeat(MAX_APP_ID_LENGTH)}`;
    expect(() => checkAppId(id)).toThrow(/too long/);
  });
});

describe('checkAppPath', () => {
  const dir = mkdtempSync(join(tmpdir(), 'clear-a11y-app-'));
  writeFileSync(join(dir, 'app-debug.apk'), 'x');
  mkdirSync(join(dir, 'Fixture.app'));
  mkdirSync(join(dir, 'sub'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('resolves existing files and directories relative to cwd', async () => {
    expect(await checkAppPath('app-debug.apk', dir)).toBe(join(dir, 'app-debug.apk'));
    expect(await checkAppPath('Fixture.app', dir)).toBe(join(dir, 'Fixture.app'));
    expect(await checkAppPath('Fixture.app/', dir)).toBe(join(dir, 'Fixture.app'));
    expect(await checkAppPath('sub/../app-debug.apk', dir)).toBe(join(dir, 'app-debug.apk'));
  });

  it('accepts an existing absolute path anywhere', async () => {
    const abs = join(dir, 'app-debug.apk');
    expect(await checkAppPath(abs, join(dir, 'sub'))).toBe(abs);
    expect(await checkAppPath(abs, '/')).toBe(abs);
  });

  it('refuses relative paths that climb out of cwd, even when the file exists', async () => {
    await expect(checkAppPath('../app-debug.apk', join(dir, 'sub'))).rejects.toThrow(
      /leaves the working directory/,
    );
    await expect(checkAppPath('..', join(dir, 'sub'))).rejects.toThrow(
      /leaves the working directory/,
    );
  });

  it('rejects missing paths, URLs and huge input', async () => {
    await expect(checkAppPath('missing.apk', dir)).rejects.toThrow(/does not exist/);
    await expect(checkAppPath(join(dir, 'missing.ipa'), dir)).rejects.toThrow(/does not exist/);
    await expect(checkAppPath('https://example.com/app.apk', dir)).rejects.toThrow(/not a URL/);
    await expect(checkAppPath('x'.repeat(2000), dir)).rejects.toThrow(/too long/);
  });
});

describe('checkAppiumUrl', () => {
  it.each([
    ['http://127.0.0.1:4723', 'http://127.0.0.1:4723'],
    ['http://127.0.0.1:4723/', 'http://127.0.0.1:4723'],
    ['http://localhost:4723/wd/hub/', 'http://localhost:4723/wd/hub'],
    ['https://LOCALHOST:4723', 'https://localhost:4723'],
    ['http://[::1]:4723', 'http://[::1]:4723'],
    ['http://localhost:4723/?x=1#y', 'http://localhost:4723'],
  ])('accepts %s', (value, expected) => {
    expect(checkAppiumUrl(value)).toBe(expected);
  });

  it.each([
    'http://appium.example.com:4723',
    'http://10.0.0.5:4723',
    'http://192.168.1.2:4723',
    'http://0.0.0.0:4723',
    'http://localhost.evil.com:4723',
    'http://127.0.0.1.nip.io:4723',
  ])('rejects the remote server %s', (value) => {
    expect(() => checkAppiumUrl(value)).toThrow(/this machine/);
  });

  it('rejects other schemes, credentials, relative and huge input', () => {
    expect(() => checkAppiumUrl('ws://localhost:4723')).toThrow(/http\(s\)/);
    expect(() => checkAppiumUrl('file:///tmp/appium')).toThrow(/http\(s\)/);
    expect(() => checkAppiumUrl('http://u:p@localhost:4723')).toThrow(/credentials/);
    expect(() => checkAppiumUrl('localhost:4723/wd')).toThrow(InputError);
    expect(() => checkAppiumUrl('/wd/hub')).toThrow(/not an absolute URL/);
    expect(() => checkAppiumUrl(`http://localhost/${'a'.repeat(3000)}`)).toThrow(/too long/);
  });
});

describe('checkDeepLink', () => {
  it.each([
    'clearfixture://screen/missing-label',
    'myapp://settings',
    'https://example.com/app/settings?tab=2',
    'com.example.shop://cart',
  ])('accepts %s', (link) => {
    expect(checkDeepLink(link)).toBe(link);
  });

  it('rejects text that is not a deep link', () => {
    expect(() => checkDeepLink('settings')).toThrow(/not a deep link/);
    expect(() => checkDeepLink('/screen/settings')).toThrow(/not a deep link/);
    expect(() => checkDeepLink('myapp://')).toThrow(/not a deep link/);
    expect(() => checkDeepLink('mailto:a@b.c')).toThrow(/not a deep link/);
  });

  it('rejects schemes that open files or run code', () => {
    expect(() => checkDeepLink('file:///etc/passwd')).toThrow(/file: scheme/);
    expect(() => checkDeepLink('content://com.android.contacts/data')).toThrow(/content: scheme/);
    expect(() => checkDeepLink('JavaScript://x%0Aalert(1)')).toThrow(/javascript: scheme/);
  });

  it('rejects spaces, control characters and huge input', () => {
    expect(() => checkDeepLink('myapp://a b')).toThrow(/spaces or control/);
    expect(() => checkDeepLink('myapp://a\nb')).toThrow(/spaces or control/);
    expect(() => checkDeepLink('myapp://a\u0000b')).toThrow(/spaces or control/);
    expect(() => checkDeepLink(`myapp://${'a'.repeat(3000)}`)).toThrow(/too long/);
  });
});
