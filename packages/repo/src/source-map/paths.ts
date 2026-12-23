/** Repo-relative paths from file references found at runtime (pure). */

export const toPosix = (p: string) => p.replace(/\\/g, '/');

/** Removes trailing slashes in linear time (a `/\/+$/` regex backtracks on long runs of `/`). */
function trimTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end--;
  return value.slice(0, end);
}

/**
 * Repo-relative POSIX path for a file reference, or undefined when it points outside the repo.
 * Accepts absolute paths (POSIX or Windows), "./src/App.tsx" and dev-server style "/src/App.tsx".
 */
export function normalizeRepoPath(file: string, repoRoot: string): string | undefined {
  const f = toPosix(file.trim());
  const root = trimTrailingSlashes(toPosix(repoRoot));
  const sameRoot = (a: string, b: string) =>
    /^[a-zA-Z]:/.test(b)
      ? a.toLowerCase().startsWith(`${b.toLowerCase()}/`)
      : a.startsWith(`${b}/`);
  let rel: string;
  if (sameRoot(f, root)) rel = f.slice(root.length + 1);
  else if (/^[a-zA-Z]:\//.test(f)) return undefined;
  else rel = f.replace(/^\.?\/+/, '');
  rel = rel.replace(/^\.\//, '');
  if (!rel || rel.split('/').includes('..')) return undefined;
  return rel;
}
