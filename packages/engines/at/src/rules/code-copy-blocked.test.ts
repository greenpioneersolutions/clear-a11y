import {
  codeCopyBlockedRule,
  detectCodeCopyBlocked,
  looksLikeShownCode,
  type ShownCodeInput,
} from './code-copy-blocked.js';

const code = (over: Partial<ShownCodeInput>): ShownCodeInput => ({
  text: '4821 9033',
  context: 'Your backup codes',
  selectNone: false,
  copyCancelled: false,
  ...over,
});

describe('at/code-copy-blocked', () => {
  it('has rule metadata', () => {
    expect(codeCopyBlockedRule.id).toBe('at/code-copy-blocked');
    expect(codeCopyBlockedRule.wcag).toEqual(['3.3.8']);
    expect(codeCopyBlockedRule.tier).toBe('needs-review');
  });

  it('recognizes codes and refuses words', () => {
    for (const t of ['4821 9033', 'ABCD-1234', 'JBSWY3DPEHPK3PXP', 'a7k2m9q4', '739204'])
      expect(looksLikeShownCode(t), t).toBe(true);
    for (const t of ['Step 2', 'Sign in', 'Verify', 'abc', 'Room 12b', '12 - 34', 'A--1234', ''])
      expect(looksLikeShownCode(t), t).toBe(false);
    expect(looksLikeShownCode(`${'1 '.repeat(50_000)}`)).toBe(false);
  });

  it('detects a sign-in code that cannot be selected or copied', () => {
    expect(detectCodeCopyBlocked(code({ selectNone: true }))).toEqual(['select-none']);
    expect(detectCodeCopyBlocked(code({ copyCancelled: true }))).toEqual(['copy-cancelled']);
    expect(
      detectCodeCopyBlocked(
        code({
          context: 'Enter this setup key in your authenticator app',
          selectNone: true,
          copyCancelled: true,
        }),
      ),
    ).toEqual(['select-none', 'copy-cancelled']);
  });

  it('does not flag codes people can copy, or codes that are not about signing in', () => {
    expect(detectCodeCopyBlocked(code({}))).toEqual([]);
    expect(
      detectCodeCopyBlocked(code({ context: 'Use discount code at checkout', selectNone: true })),
    ).toEqual([]);
    expect(detectCodeCopyBlocked(code({ text: 'Backup codes', selectNone: true }))).toEqual([]);
  });
});
