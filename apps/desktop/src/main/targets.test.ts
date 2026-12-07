import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appIdOfTarget, normalizeAppTarget, TargetError, TargetStore } from './targets.js';

describe('normalizeAppTarget', () => {
  it.each([
    ['app://com.example.shop', 'app://com.example.shop'],
    ['  app://org.cleara11y.fixture  ', 'app://org.cleara11y.fixture'],
    ['APP://com.Example.Shop_2', 'app://com.Example.Shop_2'],
    ['app://com.example.shop/', 'app://com.example.shop'],
    ['app://com.my-company.app', 'app://com.my-company.app'],
  ])('accepts %j as %s', (value, expected) => {
    expect(normalizeAppTarget(value)).toBe(expected);
  });

  it.each([
    ['com.example.shop'],
    ['https://com.example.shop'],
    ['app://'],
    ['app://shop'],
    ['app://1com.example'],
    ['app://com.example.shop/settings'],
    ['app://com.example.shop?screen=home'],
    ['app://com..example'],
    ['app://com.example shop'],
    [`app://com.${'a'.repeat(300)}`],
  ])('refuses %j with a readable message', (value) => {
    expect(() => normalizeAppTarget(value)).toThrow(TargetError);
    expect(() => normalizeAppTarget(value)).toThrow(/app:\/\/com\.example\.shop/);
  });

  it('gives the app id of a target', () => {
    expect(appIdOfTarget('app://org.cleara11y.fixture')).toBe('org.cleara11y.fixture');
    expect(() => appIdOfTarget('https://example.com/')).toThrow(TargetError);
  });
});

describe('TargetStore with app targets', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'clear-a11y-targets-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('adds an app target labelled with its app id, once, and keeps it across restarts', async () => {
    const file = join(dir, 'targets.json');
    const store = new TargetStore(file);
    const target = await store.add({ kind: 'app', value: ' app://com.example.shop/ ' });
    expect(target).toMatchObject({
      kind: 'app',
      value: 'app://com.example.shop',
      label: 'com.example.shop',
    });
    expect(await store.add({ kind: 'app', value: 'app://com.example.shop' })).toEqual(target);
    expect(
      await store.add({ kind: 'app', value: 'app://org.cleara11y.fixture', label: 'Fixture' }),
    ).toMatchObject({ label: 'Fixture' });
    const again = new TargetStore(file);
    expect((await again.list()).map((t) => t.value)).toEqual([
      'app://com.example.shop',
      'app://org.cleara11y.fixture',
    ]);
    expect(JSON.parse(await readFile(file, 'utf8')).targets[0].kind).toBe('app');
  });

  it('refuses an app target that is not app://<appId>', async () => {
    const store = new TargetStore(join(dir, 'targets.json'));
    await expect(store.add({ kind: 'app', value: 'https://example.com/' })).rejects.toThrow(
      TargetError,
    );
    await expect(store.add({ kind: 'url', value: 'app://com.example.shop' })).rejects.toThrow(
      'Only http:// and https:// addresses can be scanned.',
    );
    expect(await store.list()).toEqual([]);
  });
});
