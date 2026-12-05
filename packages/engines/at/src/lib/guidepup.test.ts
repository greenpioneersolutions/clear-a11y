import { silentLogger } from '@clear-a11y/browser';
import {
  confirmWithScreenReader,
  guidepupScreenReaderFor,
  loadGuidepup,
  readAloud,
  type ScreenReaderAdapter,
} from './guidepup.js';

/** A stand-in screen reader that says the next line of a script on each "next item". */
function fakeReader(script: string[]): ScreenReaderAdapter & { calls: string[] } {
  const said: string[] = [];
  const calls: string[] = [];
  return {
    name: 'voiceover',
    calls,
    start: async () => void calls.push('start'),
    stop: async () => void calls.push('stop'),
    next: async () => {
      calls.push('next');
      said.push(script[Math.min(said.length, script.length - 1)]!);
    },
    spokenPhrases: async () => [...said],
  };
}

describe('guidepup adapter', () => {
  it('is off unless enabled', async () => {
    expect(await loadGuidepup(false, silentLogger)).toBeUndefined();
  });

  it('is unavailable on platforms Guidepup does not support', async () => {
    expect(guidepupScreenReaderFor('linux')).toBeUndefined();
    expect(guidepupScreenReaderFor('darwin')).toBe('voiceover');
    expect(guidepupScreenReaderFor('win32')).toBe('nvda');
    expect(await loadGuidepup(true, silentLogger, 'linux')).toBeUndefined();
  });

  it('raises confidence only when the screen reader confirmed the problem', () => {
    expect(confirmWithScreenReader(0.8, false)).toBe(0.8);
    expect(confirmWithScreenReader(0.8, true)).toBe(0.9);
  });

  it('reads aloud until the limit or until the reader repeats itself at the end', async () => {
    const short = fakeReader(['Shop, heading level 1', 'Cart Cart, link', 'end of web content']);
    expect(await readAloud(short, 50)).toEqual([
      'Shop, heading level 1',
      'Cart Cart, link',
      'end of web content',
      'end of web content',
      'end of web content',
      'end of web content',
    ]);
    expect(short.calls[0]).toBe('start');
    expect(short.calls.at(-1)).toBe('stop');
    const long = fakeReader(['a', 'b', 'c', 'd', 'e']);
    expect(await readAloud(long, 2)).toEqual(['a', 'b']);
  });

  it('stops the screen reader even when reading fails', async () => {
    const r = fakeReader(['a']);
    r.next = async () => {
      throw new Error('no focus');
    };
    await expect(readAloud(r, 5)).rejects.toThrow('no focus');
    expect(r.calls).toEqual(['start', 'stop']);
  });

  // Drives the real OS screen reader. Never in CI: opt in with CLEAR_A11Y_GUIDEPUP=1 after
  // installing @guidepup/guidepup and setting up VoiceOver or NVDA as its docs describe.
  it.skipIf(process.env['CLEAR_A11Y_GUIDEPUP'] !== '1')(
    'starts and stops the real screen reader',
    async () => {
      const reader = await loadGuidepup(true, silentLogger);
      expect(reader).toBeDefined();
      await reader!.start();
      await reader!.stop();
    },
  );
});
