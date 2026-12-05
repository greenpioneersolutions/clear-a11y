import { execFile } from 'node:child_process';
import { copyFile, lstat, mkdir, mkdtemp, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Folders never copied when the repo is not a git work tree. */
export const SKIPPED_DIRS = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'build',
  'out',
  'coverage',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.turbo',
  '.cache',
  '.nx',
  '.clear-a11y',
  'storybook-static',
]);

/** Largest scratch copy, in files and bytes. */
export const MAX_COPY_FILES = 20_000;
export const MAX_COPY_BYTES = 500 * 1024 * 1024;

export interface ScratchWorktree {
  /** The copy's root: the repo as scanned, ready to patch and retest. */
  dir: string;
  files: number;
  /** How the file list was made. */
  listedBy: 'git' | 'walk';
  /** Removes the copy. */
  cleanup(): Promise<void>;
}

const toPosix = (p: string) => p.split(sep).join('/');

/** Files of a git work tree: tracked and untracked-but-not-ignored, so uncommitted edits count. */
async function gitFiles(root: string): Promise<string[] | undefined> {
  try {
    const { stdout } = await run(
      'git',
      ['-C', root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      { maxBuffer: 64 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } },
    );
    return [...new Set(stdout.split('\0').filter(Boolean))];
  } catch {
    return undefined;
  }
}

async function walk(root: string, dir = root, out: string[] = []): Promise<string[]> {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIPPED_DIRS.has(e.name)) await walk(root, join(dir, e.name), out);
    } else if (e.isFile()) out.push(toPosix(relative(root, join(dir, e.name))));
    if (out.length > MAX_COPY_FILES) break;
  }
  return out;
}

/**
 * Copies the repo's working tree into a new temporary folder: the "temporary worktree" each
 * drafted patch is applied and retested in. Not `git worktree add`: that checks out a commit and
 * would lose the uncommitted changes the report was made from, and it writes into the user's
 * `.git`. Only regular files are copied (symlinks are skipped); `node_modules` is linked, not
 * copied, so a configured dev server or Storybook can still start.
 */
export async function createScratchWorktree(repoRoot: string): Promise<ScratchWorktree> {
  const listed = await gitFiles(repoRoot);
  const files = listed ?? (await walk(repoRoot));
  if (files.length > MAX_COPY_FILES)
    throw new Error(
      `The repo has more than ${MAX_COPY_FILES} files; too many for a scratch copy. Scan and fix a smaller folder (a package of a monorepo).`,
    );
  const dir = await mkdtemp(join(tmpdir(), 'clear-a11y-fix-'));
  const cleanup = () => rm(dir, { recursive: true, force: true });
  try {
    let bytes = 0;
    let copied = 0;
    for (const file of files) {
      if (file.split('/').some((part) => part === '..' || part === '.git')) continue;
      const from = join(repoRoot, file);
      const info = await lstat(from).catch(() => undefined);
      // Deleted-but-tracked files are missing; symlinks could point outside the repo.
      if (!info?.isFile()) continue;
      bytes += info.size;
      if (bytes > MAX_COPY_BYTES)
        throw new Error(
          `The repo is larger than ${MAX_COPY_BYTES / 1024 / 1024} MB; too large for a scratch copy.`,
        );
      const to = join(dir, file);
      await mkdir(dirname(to), { recursive: true });
      await copyFile(from, to);
      copied++;
    }
    const modules = join(repoRoot, 'node_modules');
    if ((await lstat(modules).catch(() => undefined))?.isDirectory())
      await symlink(modules, join(dir, 'node_modules'), 'junction').catch(() => undefined);
    return { dir, files: copied, listedBy: listed ? 'git' : 'walk', cleanup };
  } catch (e) {
    await cleanup();
    throw e;
  }
}
