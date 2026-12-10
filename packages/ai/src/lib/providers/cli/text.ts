/** Short, single-line excerpt of CLI output for error messages. */
export function excerpt(text: string, max = 200): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max);
}
