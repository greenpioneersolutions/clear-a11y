import {
  adbArgs,
  auditTypeName,
  defaultExec,
  IOS_CONTENT_SIZES,
  iosContentSize,
  isUnsupportedCommandError,
  parseTalkBackSpeech,
  platformAuditIssues,
  sleep,
  swipeRightArgs,
} from './controls.js';

describe('iosContentSize', () => {
  it.each([
    [1, 'large'],
    [1.3, 'extra-extra-large'],
    [2, 'accessibility-large'],
    [3, 'accessibility-extra-extra-extra-large'],
    [5, 'accessibility-extra-extra-extra-large'],
    [0.5, 'large'],
    [1.12, 'extra-large'],
    [1.5, 'accessibility-medium'],
  ])('scale %s is %s', (scale, category) => {
    expect(iosContentSize(scale)).toBe(category);
  });

  it('lists the categories from smallest to largest', () => {
    const factors = IOS_CONTENT_SIZES.map((s) => s.factor);
    expect(factors).toEqual([...factors].sort((a, b) => a - b));
    expect(IOS_CONTENT_SIZES[0]).toEqual({ category: 'large', factor: 1 });
  });
});

describe('adbArgs', () => {
  it('targets the device when a udid is known', () => {
    expect(adbArgs('emulator-5554', ['shell', 'input', 'keyevent', '61'])).toEqual([
      '-s',
      'emulator-5554',
      'shell',
      'input',
      'keyevent',
      '61',
    ]);
  });
  it('leaves the device to adb when there is no udid', () => {
    expect(adbArgs(undefined, ['logcat', '-c'])).toEqual(['logcat', '-c']);
  });
});

describe('swipeRightArgs', () => {
  it('swipes across the middle of the screen in whole pixels', () => {
    expect(swipeRightArgs({ width: 1080, height: 2400 })).toEqual([
      'shell',
      'input',
      'swipe',
      '216',
      '1200',
      '864',
      '1200',
      '120',
    ]);
    expect(swipeRightArgs({ width: 1081, height: 2401 })).toEqual([
      'shell',
      'input',
      'swipe',
      '216',
      '1201',
      '865',
      '1201',
      '120',
    ]);
  });
});

describe('parseTalkBackSpeech', () => {
  it('keeps the spoken text, trimmed, de-duplicated in order', () => {
    const log = [
      '--------- beginning of main',
      '12-06 10:00:00.000  1234  1234 V TalkBack: SpeechControllerImpl: Speaking: Send, button ',
      '12-06 10:00:00.600  1234  1234 V TalkBack: speak("Terms apply")',
      '12-06 10:00:01.200  1234  1234 V TalkBack: SpeechControllerImpl: Speaking: Send, button',
      '12-06 10:00:01.800  1234  1234 V TalkBack: speak: Close',
      '12-06 10:00:02.400  1234  1234 V TalkBack: FocusProcessor: accessibility focus moved',
      '12-06 10:00:03.000  1234  1234 V TalkBack: Speaking: ',
    ].join('\n');
    expect(parseTalkBackSpeech(log)).toEqual(['Send, button', 'Terms apply', 'Close']);
  });

  it('handles Windows line endings and empty logs', () => {
    expect(
      parseTalkBackSpeech('V TalkBack: Speaking: One\r\nV TalkBack: Speaking: Two\r\n'),
    ).toEqual(['One', 'Two']);
    expect(parseTalkBackSpeech('')).toEqual([]);
  });

  it('accepts "speak", "=" separators and tabs, and drops a separator only once', () => {
    expect(
      parseTalkBackSpeech(
        'V TalkBack: speak= ("Next")\nV TalkBack: Speaking\t\t:\tSave\nV TalkBack: Speaking: : odd',
      ),
    ).toEqual(['Next', 'Save', ': odd']);
  });

  it('does not treat words that merely contain "speak" as markers', () => {
    expect(parseTalkBackSpeech('V TalkBack: speaker volume changed')).toEqual([]);
  });
});

describe('auditTypeName', () => {
  it.each([
    ['XCUIAccessibilityAuditTypeContrast', 'contrast'],
    ['XCUIAccessibilityAuditTypeDynamicType', 'dynamicType'],
    ['XCUIAccessibilityAuditTypeHitRegion', 'hitRegion'],
    ['XCUIAccessibilityAuditTypeSufficientElementDescription', 'sufficientElementDescription'],
    ['textClipped', 'textClipped'],
  ])('%s is %s', (raw, name) => {
    expect(auditTypeName(raw)).toBe(name);
  });
  it('falls back for missing or numeric types', () => {
    expect(auditTypeName(undefined)).toBe('unknown');
    expect(auditTypeName('')).toBe('unknown');
    expect(auditTypeName(4)).toBe('4');
  });
});

describe('platformAuditIssues', () => {
  it('maps Xcode audit items to platform audit issues', () => {
    const issues = platformAuditIssues([
      {
        auditType: 'XCUIAccessibilityAuditTypeContrast',
        compactDescription: 'Contrast nearly passed',
        detailedDescription: 'The contrast ratio is 2.3:1',
        element: {
          label: 'Terms apply',
          name: 'low_contrast_text',
          rect: { x: 1, y: 2, width: 3, height: 4 },
        },
      },
      {
        auditType: 'XCUIAccessibilityAuditTypeHitRegion',
        detailedDescription: 'Hit area is too small',
        elementDescription: 'Close button',
      },
      { auditType: 'XCUIAccessibilityAuditTypeDynamicType' },
    ]);
    expect(issues).toEqual([
      {
        type: 'contrast',
        description: 'Contrast nearly passed',
        label: 'Terms apply',
        id: 'low_contrast_text',
        bounds: { x: 1, y: 2, width: 3, height: 4 },
      },
      { type: 'hitRegion', description: 'Hit area is too small', label: 'Close button' },
      { type: 'dynamicType', description: 'dynamicType' },
    ]);
  });

  it('reads element details from elementAttributes too', () => {
    expect(
      platformAuditIssues([
        {
          auditType: 'XCUIAccessibilityAuditTypeTrait',
          compactDescription: 'Trait mismatch',
          elementAttributes: { label: 'Continue', name: 'continue_pressable' },
        },
      ]),
    ).toEqual([
      { type: 'trait', description: 'Trait mismatch', label: 'Continue', id: 'continue_pressable' },
    ]);
  });

  it('skips non-object items, bad rects and returns [] for non-arrays', () => {
    expect(
      platformAuditIssues([
        'junk',
        null,
        { auditType: 'contrast', compactDescription: 'x', element: { rect: { x: 'a' } } },
      ]),
    ).toEqual([{ type: 'contrast', description: 'x' }]);
    expect(platformAuditIssues(null)).toEqual([]);
    expect(platformAuditIssues({ auditType: 'contrast' })).toEqual([]);
  });
});

describe('isUnsupportedCommandError', () => {
  it.each([
    'Appium: unknown method: Unknown mobile command "performAccessibilityAudit"',
    'Appium: unknown command: The requested resource could not be found',
    'Appium: unknown error: Accessibility audit is only supported since Xcode 15',
    'Appium: unsupported operation: not supported on real devices',
    'Appium: unknown error: Method has not yet been implemented',
  ])('is true for "%s"', (message) => {
    expect(isUnsupportedCommandError(new Error(message))).toBe(true);
  });
  it('is false for other errors', () => {
    expect(isUnsupportedCommandError(new Error('Appium: invalid session id: gone'))).toBe(false);
    expect(isUnsupportedCommandError('unknown command')).toBe(false);
  });
});

describe('defaultExec', () => {
  it('runs a command and returns its output', async () => {
    const { stdout } = await defaultExec(process.execPath, ['-e', 'process.stdout.write("hi")'], {
      timeoutMs: 10_000,
    });
    expect(stdout).toBe('hi');
  });
  it('rejects when the command fails', async () => {
    await expect(defaultExec(process.execPath, ['-e', 'process.exit(3)'])).rejects.toThrow();
  });
});

describe('sleep', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  it('resolves after the given time', async () => {
    let done = false;
    const p = sleep(300).then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(299);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(done).toBe(true);
  });
});
