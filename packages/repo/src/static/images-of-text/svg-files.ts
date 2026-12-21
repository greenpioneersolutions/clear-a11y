import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { svgTextOf } from '@clear-a11y/engine-at/images-of-text';
import type { RepoConfig } from '../../config.js';
import { listSourceFiles } from '../../detect/files.js';

/** Most SVG files read in one repo: enough for an app's images, bounded for vendored icon sets. */
export const MAX_SVG_FILES = 2000;
/** Largest SVG file read, in bytes: a picture of a few words is small; icon sprites are not. */
export const MAX_SVG_BYTES = 100_000;

/**
 * The words each SVG file in the repo draws in `<text>` (`<tspan>`, `<textPath>`) or
 * `<foreignObject>`, keyed by absolute path. Files that draw no text are left out. The files are
 * read as text, never run; the repo's IGNORED_DIRS, dot-directories, symbolic links and
 * `repo.exclude` are skipped. The image-of-text lint rule looks the paths of `<img src>` up here.
 */
export async function svgTextFiles(
  root: string,
  config: Pick<RepoConfig, 'exclude' | 'maxFileBytes'>,
): Promise<Record<string, string>> {
  const listed = await listSourceFiles(root, ['.'], {
    extensions: ['svg'],
    exclude: config.exclude,
    maxFiles: MAX_SVG_FILES,
    maxFileBytes: Math.min(config.maxFileBytes, MAX_SVG_BYTES),
  });
  const out: Record<string, string> = {};
  for (const file of listed.files) {
    const abs = join(root, file);
    const text = svgTextOf(await readFile(abs, 'utf-8').catch(() => ''));
    if (text) out[abs] = text;
  }
  return out;
}
