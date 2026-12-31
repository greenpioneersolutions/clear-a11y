/**
 * Names of controls a probe must never operate on a page it doesn't own: they may delete, buy,
 * send, sign out or change an account. Matched against the control's accessible name (and, for
 * fields, its label, name, id and placeholder).
 */
export const UNSAFE_CONTROL_NAME =
  /\b(delete|remove|discard|clear|cancel|unsubscribe|subscribe|sign ?out|log ?out|pay|buy|purchase|order|checkout|send|submit|reset|close (?:my )?account|deactivate|destroy|erase|wipe|transfer)\b/i;

/** Pure: true when a control with this name is safe for a probe to press, type into or change. */
export function isSafeToProbe(name: string): boolean {
  return !UNSAFE_CONTROL_NAME.test(name);
}
