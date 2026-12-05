import type { FixEdit } from '@clear-a11y/ai';

export type ApplyResult = { ok: true; text: string } | { ok: false; reason: string };

/** 1-based line number of a character offset. */
const lineAt = (text: string, offset: number) => text.slice(0, offset).split('\n').length;

/**
 * Applies find/replace edits in order. Each `find` must occur exactly once in the file as it is
 * when that edit applies, and must touch lines `window.first`..`window.last` (the snippet the
 * model saw), so a draft can't change code elsewhere in the file.
 */
export function applyEdits(
  text: string,
  edits: readonly FixEdit[],
  window: { first: number; last: number },
): ApplyResult {
  let out = text;
  for (const [n, edit] of edits.entries()) {
    const label = `edit ${n + 1}`;
    const at = out.indexOf(edit.find);
    if (at < 0) return { ok: false, reason: `${label}: its text is not in the file` };
    if (out.indexOf(edit.find, at + 1) >= 0)
      return { ok: false, reason: `${label}: its text occurs more than once in the file` };
    const start = lineAt(out, at);
    const end = lineAt(out, at + edit.find.length);
    if (end < window.first || start > window.last)
      return {
        ok: false,
        reason: `${label}: it changes lines ${start}-${end}, outside the lines around the finding`,
      };
    out = out.slice(0, at) + edit.replace + out.slice(at + edit.find.length);
  }
  if (out === text) return { ok: false, reason: 'the edits change nothing' };
  return { ok: true, text: out };
}
