import type { Page } from '@clear-a11y/browser';
import {
  MACOS_APP_IDS,
  nvdaToWebContent,
  voiceOverToWebContent,
  type GuidepupDriver,
  type GuidepupModule,
} from './web-content.js';

const KEYS: GuidepupModule = {
  macOSActivateId: async () => undefined,
  MacOSKeyCodes: { Control: 59, Escape: 53, Backspace: 51, Enter: 36 },
  WindowsKeyCodes: { Escape: 27, Home: 36 },
  WindowsModifiers: { Alt: 'alt', Control: 'control' },
};

/** A stand-in Playwright page: records what was done to it. */
function fakePage(title = 'Returns: reading order barrier') {
  const calls: string[] = [];
  const page = {
    context: () => ({ browser: () => ({ browserType: () => ({ name: () => 'chromium' }) }) }),
    title: async () => title,
    bringToFront: async () => void calls.push('bringToFront'),
    locator: () => ({
      waitFor: async () => undefined,
      focus: async () => void calls.push('focus'),
      click: async () => void calls.push('click'),
      blur: async () => void calls.push('blur'),
    }),
    evaluate: async (_fn: unknown, arg: unknown) => void calls.push(`evaluate ${String(arg)}`),
  };
  return { page: page as unknown as Page, calls };
}

/** A stand-in Guidepup reader whose last phrase is decided by `answer` after each command. */
function fakeDriver(answer: (command: string) => string | undefined): GuidepupDriver & {
  calls: string[];
} {
  const calls: string[] = [];
  let last = '';
  const say = (command: string) => {
    calls.push(command);
    last = answer(command) ?? last;
  };
  return {
    calls,
    keyboardCommands: {
      openItemChooser: 'openItemChooser',
      exitFocusMode: 'exitFocusMode',
      reportTitle: 'reportTitle',
      readNextFocusableItem: 'readNextFocusableItem',
      toggleBetweenBrowseAndFocusMode: 'toggleBetweenBrowseAndFocusMode',
    },
    perform: async (command) =>
      say(typeof command === 'string' ? command : JSON.stringify(command)),
    type: async (text) => say(`type ${text}`),
    interact: async () => say('interact'),
    lastSpokenPhrase: async () => last,
    clearSpokenPhraseLog: async () => void calls.push('clear'),
  };
}

describe('moving a real screen reader into the page', () => {
  it('VoiceOver: activates the browser, picks "web content" in the Item Chooser and interacts', async () => {
    const activated: string[] = [];
    const vo = fakeDriver((c) =>
      c === 'openItemChooser' ? 'Item Chooser menu' : c === 'type b' ? 'web content' : undefined,
    );
    const { page, calls } = fakePage();
    await voiceOverToWebContent(
      vo,
      { ...KEYS, macOSActivateId: async (id) => void activated.push(id) },
      page,
      { pauseMs: 0 },
    );
    expect(activated).toEqual([MACOS_APP_IDS['chromium']]);
    expect(vo.calls.filter((c) => c.startsWith('type'))).toEqual(['type w', 'type e', 'type b']);
    expect(vo.calls.slice(-3)).toEqual(['{"keyCode":36}', 'interact', 'clear']);
    // The marker that makes the page show up in the Item Chooser is added, then always removed.
    expect(calls.filter((c) => c.startsWith('evaluate'))).toEqual([
      'evaluate add',
      'evaluate remove',
    ]);
  });

  it('VoiceOver: gives up with a clear error when the Item Chooser never opens', async () => {
    const vo = fakeDriver(() => 'toolbar');
    const { page, calls } = fakePage();
    await expect(voiceOverToWebContent(vo, KEYS, page, { pauseMs: 0 })).rejects.toThrow(
      /Item Chooser/,
    );
    expect(vo.calls.filter((c) => c === 'openItemChooser').length).toBe(10);
    expect(calls).toContain('evaluate remove');
  });

  it('VoiceOver: gives up when "web content" is not in the Item Chooser', async () => {
    const vo = fakeDriver((c) => (c === 'openItemChooser' ? 'Item Chooser menu' : 'toolbar'));
    const { page } = fakePage();
    await expect(voiceOverToWebContent(vo, KEYS, page, { pauseMs: 0 })).rejects.toThrow(
      /web content/,
    );
    expect(vo.calls).not.toContain('interact');
  });

  it('NVDA: focuses the browser window, settles in browse mode and moves to the top', async () => {
    let switched = 0;
    const nvda = fakeDriver((c) => {
      if (c.includes('"modifiers":["alt"]')) switched++;
      if (c === 'reportTitle')
        return switched ? 'Returns: reading order barrier - Google Chrome For Testing' : 'Taskbar';
      return undefined;
    });
    const { page, calls } = fakePage();
    await nvdaToWebContent(nvda, KEYS, page, { pauseMs: 0 });
    expect(switched).toBe(1);
    expect(calls).toEqual(['bringToFront', 'focus', 'click', 'blur']);
    expect(nvda.calls.at(-1)).toBe('{"keyCode":[36],"modifiers":["control"]}');
    expect(nvda.calls.at(-2)).toBe('clear');
  });

  it('NVDA: gives up with a clear error when the browser window never gets focus', async () => {
    const nvda = fakeDriver((c) => (c === 'reportTitle' ? 'Taskbar' : undefined));
    const { page } = fakePage();
    await expect(nvdaToWebContent(nvda, KEYS, page, { pauseMs: 0 })).rejects.toThrow(
      /browser window/,
    );
  });
});
