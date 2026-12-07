import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Rect } from '@clear-a11y/core';
import type { ExecFn, PlatformAuditIssue } from '../types.js';
import { asRecord, isRecord } from './webdriver.js';

/**
 * Device controls that Appium does not cover (adb and `xcrun simctl`), plus small pure helpers
 * for what those tools and Xcode return. Commands run through an injected `ExecFn` so sessions
 * unit-test without adb or Xcode.
 */

const execFileAsync = promisify(execFile);

/** Runs a command with `execFile` (no shell), a 10 MB output buffer and an optional timeout. */
export const defaultExec: ExecFn = async (command, args, options) => {
  const { stdout, stderr } = await execFileAsync(command, [...args], {
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
    timeout: options?.timeoutMs ?? 0,
  });
  return { stdout: String(stdout), stderr: String(stderr) };
};

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** iOS content size categories (`xcrun simctl ui <udid> content_size`) and their text scale factor. */
export const IOS_CONTENT_SIZES: readonly { category: string; factor: number }[] = [
  { category: 'large', factor: 1 },
  { category: 'extra-large', factor: 1.12 },
  { category: 'extra-extra-large', factor: 1.24 },
  { category: 'extra-extra-extra-large', factor: 1.35 },
  { category: 'accessibility-medium', factor: 1.65 },
  { category: 'accessibility-large', factor: 1.94 },
  { category: 'accessibility-extra-large', factor: 2.35 },
  { category: 'accessibility-extra-extra-large', factor: 2.76 },
  { category: 'accessibility-extra-extra-extra-large', factor: 3.12 },
];

/**
 * The iOS content size category for a text scale: the smallest category whose factor is at
 * least 95% of `scale`, or the largest category when none is. Scale 1 is `large` (the default).
 */
export function iosContentSize(scale: number): string {
  const wanted = 0.95 * scale;
  const match = IOS_CONTENT_SIZES.find((s) => s.factor >= wanted);
  return (match ?? IOS_CONTENT_SIZES[IOS_CONTENT_SIZES.length - 1]).category;
}

/** adb arguments, targeting `udid` with `-s` when it is known. */
export function adbArgs(udid: string | undefined, args: readonly string[]): string[] {
  return udid ? ['-s', udid, ...args] : [...args];
}

/** `adb shell input swipe` from 20% to 80% across the middle of the screen (pixels), in 120 ms. */
export function swipeRightArgs(screen: { width: number; height: number }): string[] {
  const y = String(Math.round(screen.height * 0.5));
  return [
    'shell',
    'input',
    'swipe',
    String(Math.round(screen.width * 0.2)),
    y,
    String(Math.round(screen.width * 0.8)),
    y,
    '120',
  ];
}

export const TALKBACK_SERVICE =
  'com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService';

const SPEECH_WORD = /\bspeak(?:ing)?\b/i;

/** Removes wrapping parentheses and quotes: `("Send")` → `Send`. */
function unwrap(text: string): string {
  let t = text.trim();
  for (;;) {
    const first = t[0];
    const last = t[t.length - 1];
    const wrapped =
      t.length >= 2 &&
      ((first === '(' && last === ')') ||
        (first === '"' && last === '"') ||
        (first === "'" && last === "'"));
    if (!wrapped) return t;
    t = t.slice(1, -1).trim();
  }
}

/**
 * The phrases TalkBack spoke, from `adb logcat -d -s TalkBack:V` output: the text after a
 * `Speaking:` or `speak` marker, one phrase per line, trimmed and de-duplicated in order.
 * Log text is untrusted data. Experimental: TalkBack's log format is not a stable API.
 */
export function parseTalkBackSpeech(logcat: string): string[] {
  const phrases = new Set<string>();
  for (const line of logcat.split(/\r?\n/)) {
    const m = SPEECH_WORD.exec(line);
    if (!m) continue;
    // After the word: optional spaces, one optional ":" or "=", then the phrase.
    let rest = line.slice(m.index + m[0].length).trimStart();
    if (rest.startsWith(':') || rest.startsWith('=')) rest = rest.slice(1);
    const phrase = unwrap(rest);
    if (phrase) phrases.add(phrase);
  }
  return [...phrases];
}

const AUDIT_TYPE_PREFIX = 'XCUIAccessibilityAuditType';

/** `XCUIAccessibilityAuditTypeDynamicType` → `dynamicType`. */
export function auditTypeName(raw: unknown): string {
  if (typeof raw === 'number') return String(raw);
  if (typeof raw !== 'string' || raw === '') return 'unknown';
  const name = raw.startsWith(AUDIT_TYPE_PREFIX) ? raw.slice(AUDIT_TYPE_PREFIX.length) : raw;
  return name ? name[0].toLowerCase() + name.slice(1) : 'unknown';
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function toRect(value: unknown): Rect | undefined {
  if (!isRecord(value)) return undefined;
  const { x, y, width, height } = value;
  return typeof x === 'number' &&
    typeof y === 'number' &&
    typeof width === 'number' &&
    typeof height === 'number'
    ? { x, y, width, height }
    : undefined;
}

/**
 * Maps the result of XCUITest's `mobile: performAccessibilityAudit` to platform audit issues.
 * Element details come from `element` or `elementAttributes`; anything malformed is skipped.
 */
export function platformAuditIssues(raw: unknown): PlatformAuditIssue[] {
  if (!Array.isArray(raw)) return [];
  const issues: PlatformAuditIssue[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const type = auditTypeName(item['auditType']);
    const element = asRecord(item['element']);
    const attributes = asRecord(item['elementAttributes']);
    const issue: PlatformAuditIssue = {
      type,
      description:
        nonEmptyString(item['compactDescription']) ??
        nonEmptyString(item['detailedDescription']) ??
        type,
    };
    const label =
      nonEmptyString(element['label']) ??
      nonEmptyString(attributes['label']) ??
      nonEmptyString(item['elementDescription']);
    if (label) issue.label = label;
    const id = nonEmptyString(element['name']) ?? nonEmptyString(attributes['name']);
    if (id) issue.id = id;
    const bounds = toRect(element['rect']) ?? toRect(attributes['rect']);
    if (bounds) issue.bounds = bounds;
    issues.push(issue);
  }
  return issues;
}

/** True when Appium says a command does not exist or is unsupported here (old Xcode, driver). */
export function isUnsupportedCommandError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /unknown (?:mobile )?(?:command|method)|unsupported|not supported|only supported|not (?:yet )?(?:been )?implemented/i.test(
    error.message,
  );
}
