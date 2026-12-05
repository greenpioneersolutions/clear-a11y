/**
 * Moves a real screen reader from the browser's own controls into the page, at its top, before
 * it reads. Without this, VoiceOver reads the tab strip and then announces "web content" over and
 * over without entering it, and NVDA may be reading another window.
 *
 * Adapted from the `navigateVoiceOverToWebContent` and `navigateNVDAtoWebContent` helpers of
 * @guidepup/playwright (MIT, Copyright (c) 2023 Craig Morten), which that package doesn't export.
 * Changes: every retry loop is bounded and ends with a clear error, the page marker is always
 * removed, and NVDA clicks the page's top-left corner rather than its middle, so a real page's
 * link or button is not activated.
 */
import type { Logger, Page } from '@clear-a11y/browser';

export interface CommandOptions {
  capture?: boolean | 'initial';
}

/** The parts of a Guidepup screen reader (`voiceOver` or `nvda`) this module drives. */
export interface GuidepupDriver {
  /** Guidepup's own command objects (`voiceOver.keyboardCommands`, `nvda.keyboardCommands`). */
  keyboardCommands: Record<string, unknown>;
  perform(command: unknown, options?: CommandOptions): Promise<void>;
  type?(text: string, options?: CommandOptions): Promise<void>;
  interact?(options?: CommandOptions): Promise<void>;
  lastSpokenPhrase(): Promise<string>;
  clearSpokenPhraseLog(): Promise<void>;
}

/** Key codes and helpers exported by the @guidepup/guidepup module. */
export interface GuidepupModule {
  macOSActivateId?: (applicationId: string) => Promise<void>;
  MacOSKeyCodes?: Record<string, unknown>;
  WindowsKeyCodes?: Record<string, unknown>;
  WindowsModifiers?: Record<string, unknown>;
}

export interface WebContentOptions {
  /** Pause after keys that move focus between windows or menus. Tests set 0. */
  pauseMs?: number;
  /** Debug lines: what the reader said while it was being moved, so a failure can be explained. */
  log?: Logger;
}

/** macOS application ids of the browsers Playwright launches (as in @guidepup/playwright). */
export const MACOS_APP_IDS: Readonly<Record<string, string>> = {
  chromium: 'com.google.chrome.for.testing',
  firefox: 'org.mozilla.nightlyunofficial',
  webkit: 'org.webkit.Playwright',
};

/** Window-title names of the same browsers on Windows. */
export const WINDOWS_APP_NAMES: Readonly<Record<string, string>> = {
  chromium: 'Google Chrome For Testing',
  firefox: 'Nightly',
  webkit: 'Playwright',
};

const MAX_ATTEMPTS = 10;
const WEB_CONTENT = 'web content';

const clean = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const browserName = (page: Page) => page.context().browser()?.browserType().name() ?? 'chromium';

function need<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`@guidepup/guidepup does not provide ${what}`);
  return value;
}

/** In the page: adds (or removes) a hidden read-only field so the page is listed in VoiceOver's Item Chooser. */
function pageMarker(action: string): void {
  const id = '__clear_a11y_reader_marker__';
  document.getElementById(id)?.remove();
  if (action === 'remove') return;
  const marker = document.createElement('input');
  marker.id = id;
  marker.type = 'text';
  marker.value = 'Clear A11Y marker';
  marker.readOnly = true;
  marker.tabIndex = -1;
  marker.autocomplete = 'off';
  marker.setAttribute('aria-label', 'Clear A11Y marker');
  marker.style.cssText =
    'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;';
  document.body.prepend(marker);
}

/**
 * VoiceOver: brings the browser forward, opens the Item Chooser (VO-I), types "web content" until
 * VoiceOver lands on the page, selects it and interacts with it (VO-Shift-Down). Clears the log
 * so it only holds what is read from the page.
 */
export async function voiceOverToWebContent(
  vo: GuidepupDriver,
  mod: GuidepupModule,
  page: Page,
  { pauseMs = 100, log }: WebContentOptions = {},
): Promise<void> {
  const keys = need(mod.MacOSKeyCodes, 'MacOSKeyCodes');
  const activate = need(mod.macOSActivateId, 'macOSActivateId');
  const type = need(vo.type, 'voiceOver.type').bind(vo);
  const interact = need(vo.interact, 'voiceOver.interact').bind(vo);
  const appId = MACOS_APP_IDS[browserName(page)];
  if (!appId) throw new Error(`No macOS application id for ${browserName(page)}`);

  const cancel = () => vo.perform({ keyCode: keys['Control'] }, { capture: false });
  await activate(appId);
  await cancel();
  await pause(pauseMs);
  await page.bringToFront();
  await page.locator('body').waitFor();
  await page.evaluate(pageMarker, 'add');
  try {
    let open = false;
    for (let attempt = 0; attempt < MAX_ATTEMPTS && !open; attempt++) {
      await cancel();
      await pause(pauseMs);
      await vo.perform({ keyCode: keys['Escape'] }, { capture: false });
      await pause(pauseMs);
      await vo.perform(vo.keyboardCommands['openItemChooser'], { capture: true });
      const said = await vo.lastSpokenPhrase();
      log?.debug(`VoiceOver: opening the Item Chooser, heard "${said}"`);
      open = clean(said).includes('item chooser');
    }
    if (!open) {
      throw new Error(`VoiceOver's Item Chooser did not open after ${MAX_ATTEMPTS} attempts`);
    }

    let found = false;
    for (let attempt = 0; attempt < MAX_ATTEMPTS && !found; attempt++) {
      for (const character of WEB_CONTENT) {
        await cancel();
        await pause(pauseMs);
        await type(character, { capture: 'initial' });
        if (clean(await vo.lastSpokenPhrase()).includes(WEB_CONTENT)) {
          found = true;
          break;
        }
      }
      if (!found) {
        await vo.perform({ keyCode: keys['Backspace'] }, { capture: false });
        await pause(pauseMs);
      }
    }
    if (!found) {
      throw new Error(
        `VoiceOver's Item Chooser has no "${WEB_CONTENT}" after ${MAX_ATTEMPTS} attempts`,
      );
    }
    await vo.perform({ keyCode: keys['Enter'] }, { capture: false });
    await interact({ capture: false });
    await pause(pauseMs);
    await vo.clearSpokenPhraseLog();
  } finally {
    await page.evaluate(pageMarker, 'remove').catch(() => undefined);
  }
}

/**
 * NVDA: switches windows (Alt-Escape) until NVDA reports the browser's title, gives the page
 * focus, settles in browse mode and moves to the top (Control-Home). Clears the log first, so it
 * only holds what is read from the page.
 */
export async function nvdaToWebContent(
  nvda: GuidepupDriver,
  mod: GuidepupModule,
  page: Page,
  { pauseMs = 100, log }: WebContentOptions = {},
): Promise<void> {
  const keys = need(mod.WindowsKeyCodes, 'WindowsKeyCodes');
  const modifiers = need(mod.WindowsModifiers, 'WindowsModifiers');
  const commands = nvda.keyboardCommands;
  const title = clean(await page.title());
  const app = clean(WINDOWS_APP_NAMES[browserName(page)] ?? '');
  const hasFocus = (windowTitle: string) => {
    const t = clean(windowTitle);
    return (title.length > 0 && t.startsWith(title)) || (app.length > 0 && t.includes(app));
  };

  await nvda.perform(commands['exitFocusMode'], { capture: false });
  await pause(pauseMs);
  const windowTitle = async () => {
    await nvda.perform(commands['reportTitle']);
    const said = await nvda.lastSpokenPhrase();
    log?.debug(`NVDA: window title "${said}"`);
    return said;
  };
  let focused = hasFocus(await windowTitle());
  for (let attempt = 0; attempt < MAX_ATTEMPTS && !focused; attempt++) {
    await nvda.perform(
      { keyCode: [keys['Escape']], modifiers: [modifiers['Alt']] },
      { capture: false },
    );
    await pause(pauseMs * 5);
    focused = hasFocus(await windowTitle());
  }
  if (!focused) {
    throw new Error(`NVDA could not focus the browser window after ${MAX_ATTEMPTS} attempts`);
  }

  await page.bringToFront();
  // Escape moves keyboard focus from Chrome's toolbar or tab strip back to the page.
  await nvda.perform({ keyCode: [keys['Escape']] }, { capture: false });
  await pause(pauseMs);
  const body = page.locator('body');
  await body.waitFor();
  await body.focus();
  await body.click({ position: { x: 1, y: 1 } });
  await body.blur();
  // Moving to a focusable item and toggling browse/focus mode twice puts NVDA back in browse
  // mode after a window switch (https://github.com/nvaccess/nvda/issues/5758).
  await nvda.perform(commands['readNextFocusableItem'], { capture: false });
  await pause(pauseMs);
  await nvda.perform(commands['toggleBetweenBrowseAndFocusMode'], { capture: false });
  await pause(pauseMs);
  await nvda.perform(commands['toggleBetweenBrowseAndFocusMode'], { capture: false });
  await pause(pauseMs);
  await nvda.perform(commands['exitFocusMode'], { capture: false });
  await pause(pauseMs);
  log?.debug(`NVDA: in the page, last heard "${await nvda.lastSpokenPhrase()}"`);
  await nvda.clearSpokenPhraseLog();
  await nvda.perform({ keyCode: [keys['Home']], modifiers: [modifiers['Control']] });
}
