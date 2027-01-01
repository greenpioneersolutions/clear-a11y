import { silentLogger, type Page } from '@clear-a11y/browser';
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
    enterWebContent: async () => void calls.push('enter'),
    next: async () => {
      calls.push('next');
      said.push(script[Math.min(said.length, script.length - 1)]!);
    },
    toFocus: async () => void calls.push('focus'),
    act: async () => void calls.push('act'),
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

  const page = {} as Page;

  it('reads aloud until the limit or until the reader repeats itself at the end', async () => {
    const short = fakeReader(['Shop, heading level 1', 'Cart Cart, link', 'end of web content']);
    expect(await readAloud(short, page, 50)).toEqual([
      'Shop, heading level 1',
      'Cart Cart, link',
      'end of web content',
      'end of web content',
      'end of web content',
      'end of web content',
    ]);
    expect(short.calls.slice(0, 3)).toEqual(['start', 'enter', 'next']);
    expect(short.calls.at(-1)).toBe('stop');
    const long = fakeReader(['a', 'b', 'c', 'd', 'e']);
    expect(await readAloud(long, page, 2)).toEqual(['a', 'b']);
  });

  it('stops when the reader is stuck saying one thing between silences, and drops the silences', async () => {
    // What VoiceOver did on a CI runner that never entered the page: the same phrase, then nothing.
    const loop = Array.from({ length: 150 }, () => ['Returns web content', '']).flat();
    const stuck = fakeReader(['Shop, heading level 1', ...loop]);
    const log = await readAloud(stuck, page, 300);
    expect(log).toEqual([
      'Shop, heading level 1',
      'Returns web content',
      'Returns web content',
      'Returns web content',
      'Returns web content',
    ]);
    expect(stuck.calls.filter((c) => c === 'next').length).toBeLessThan(20);
  });

  it('enters the page once more when the first reading heard only one thing', async () => {
    // VoiceOver right after it starts: still on the "web content" group, not inside it.
    const readings = [['Team web content'], ['heading level 1 Meet the team', 'end of main']];
    const reader = fakeReader([]);
    let said: string[] = [];
    let script: string[] = [];
    reader.enterWebContent = async () => {
      reader.calls.push('enter');
      script = readings.shift() ?? [];
      said = []; // like Guidepup: entering the page clears the log
    };
    reader.next = async () => {
      reader.calls.push('next');
      said.push(script[Math.min(said.length, script.length - 1)] ?? '');
    };
    reader.spokenPhrases = async () => [...said];
    const log = await readAloud(reader, page, 50);
    expect(reader.calls.filter((c) => c === 'enter')).toHaveLength(2);
    expect(log.slice(0, 2)).toEqual(['heading level 1 Meet the team', 'end of main']);
    expect(reader.calls.filter((c) => c === 'start' || c === 'stop')).toEqual(['start', 'stop']);
  });

  it('enters the page again when the reading starts by repeating itself', async () => {
    // Seen on a macOS runner: VoiceOver stayed on the window's "web content" group, then said
    // where it was. Two distinct phrases, but it never read the page.
    const stuck = [
      'Team web content',
      'Team web content',
      'Team web content',
      'Team web content',
      'You are currently on a web content',
    ];
    const readings = [stuck, stuck, ['heading level 1 Meet the team', 'end of main']];
    const reader = fakeReader([]);
    let said: string[] = [];
    let script: string[] = [];
    reader.enterWebContent = async () => {
      reader.calls.push('enter');
      script = readings.shift() ?? [];
      said = [];
    };
    reader.next = async () => {
      reader.calls.push('next');
      said.push(script[Math.min(said.length, script.length - 1)] ?? '');
    };
    reader.spokenPhrases = async () => [...said];
    const log = await readAloud(reader, page, 50);
    expect(reader.calls.filter((c) => c === 'enter')).toHaveLength(3);
    expect(log[0]).toBe('heading level 1 Meet the team');
  });

  it('stops after a long silence', async () => {
    const silent = fakeReader(['']);
    expect(await readAloud(silent, page, 300)).toEqual([]);
    // Ten silent presses per reading; a silent reading is retried, three readings at most.
    expect(silent.calls.filter((c) => c === 'enter')).toHaveLength(3);
    expect(silent.calls.filter((c) => c === 'next').length).toBeLessThanOrEqual(30);
  });

  it('stops the screen reader even when reading fails', async () => {
    const r = fakeReader(['a']);
    r.next = async () => {
      throw new Error('no focus');
    };
    await expect(readAloud(r, page, 5)).rejects.toThrow('no focus');
    expect(r.calls).toEqual(['start', 'enter', 'stop']);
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
