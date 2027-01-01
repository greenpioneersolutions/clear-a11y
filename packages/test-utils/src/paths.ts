import { existsSync, readdirSync } from 'node:fs';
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
/** Expected findings for the opt-in flash check (the flash benchmark layer, #176). */
export const fixturesFlashExpectedDir = (): string => join(fixturesDir(), 'expected-flash');
/** Expected findings for the opt-in OCR engine (the OCR benchmark layer, #174). */
export const fixturesOcrExpectedDir = (): string => join(fixturesDir(), 'expected-ocr');
/** Native app fixtures: the Expo app (fixtures/native/app) and recorded captures (fixtures/native/recorded). */
export const fixturesNativeDir = (): string => join(fixturesDir(), 'native');
/** Recorded screen captures of the fixture app, per platform and screen. */
export const fixturesNativeRecordedDir = (): string => join(fixturesNativeDir(), 'recorded');
/** Expected findings for the fixture app screens (the native benchmark layer). */
export const fixturesNativeExpectedDir = (): string => join(fixturesDir(), 'expected-native');
/** Vendored third-party test material, one folder per source (ADR 0024). */
export const fixturesExternalDir = (): string => join(fixturesDir(), 'external');
/** Expected findings for the external sources, one suite file per source. */
export const fixturesExternalExpectedDir = (): string =>
  join(fixturesDir(), 'expected', 'external');
/** Persona tasks for the fixture benchmark (fixtures/personas.json). */
export const fixturesPersonasFile = (): string => join(fixturesDir(), 'personas.json');

/**
 * Every seeded expected-findings file: each `.json` under `fixtures/expected/`, sorted. The external
 * suites in `fixtures/expected/external/` are left out: they describe pages we did not write and
 * have a different shape (`ExternalSuiteSchema`).
 */
export function seededExpectedFiles(): string[] {
  const root = fixturesExpectedDir();
  const external = fixturesExternalExpectedDir();
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (full !== external) walk(full);
      } else if (entry.name.endsWith('.json')) out.push(full);
    }
  };
  walk(root);
  return out.sort();
}
