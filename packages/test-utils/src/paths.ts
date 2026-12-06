import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Walks up from `start` to the directory holding pnpm-workspace.yaml. */
export function findWorkspaceRoot(start: string = dirname(fileURLToPath(import.meta.url))): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`No pnpm-workspace.yaml found above ${start}`);
    dir = parent;
  }
}

export const fixturesDir = (): string => join(findWorkspaceRoot(), 'fixtures');
export const fixturesSiteDir = (): string => join(fixturesDir(), 'site');
export const fixturesExpectedDir = (): string => join(fixturesDir(), 'expected');
export const fixturesReposDir = (): string => join(fixturesDir(), 'repos');
/** Expected findings for the fixture PDFs (the PDF benchmark layer). */
export const fixturesPdfExpectedDir = (): string => join(fixturesDir(), 'expected-pdf');
/** Native app fixtures: the Expo app (fixtures/native/app) and recorded captures (fixtures/native/recorded). */
export const fixturesNativeDir = (): string => join(fixturesDir(), 'native');
/** Recorded screen captures of the fixture app, per platform and screen. */
export const fixturesNativeRecordedDir = (): string => join(fixturesNativeDir(), 'recorded');
/** Expected findings for the fixture app screens (the native benchmark layer). */
export const fixturesNativeExpectedDir = (): string => join(fixturesDir(), 'expected-native');
/** Persona tasks for the fixture benchmark (fixtures/personas.json). */
export const fixturesPersonasFile = (): string => join(fixturesDir(), 'personas.json');
