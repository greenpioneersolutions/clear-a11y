import { resolveOptions, scanConfig } from './options.js';

describe('resolveOptions', () => {
  it('defaults: no automatic scans, fail on violations, in-place engines only, no screenshots', () => {
    expect(resolveOptions()).toEqual({
      autoScan: 'off',
      failOn: 'violation',
      interactive: false,
      screenshots: false,
      config: {},
    });
  });

  it('keeps the options it was given', () => {
    expect(
      resolveOptions({
        autoScan: 'navigation',
        failOn: 'likely',
        baseline: 'a11y-baseline.json',
        interactive: true,
        engines: ['static', 'keyboard'],
        screenshots: true,
        config: { timeoutMs: 5000 },
      }),
    ).toEqual({
      autoScan: 'navigation',
      failOn: 'likely',
      baseline: 'a11y-baseline.json',
      interactive: true,
      engines: ['static', 'keyboard'],
      screenshots: true,
      config: { timeoutMs: 5000 },
    });
  });

  it('accepts failOn "off" to report without failing', () => {
    expect(resolveOptions({ failOn: 'off' }).failOn).toBe('off');
  });

  it.each([
    [{ autoScan: 'always' }, /autoScan/],
    [{ failOn: 'error' }, /failOn/],
    [{ interactive: 'yes' }, /interactive/],
    [{ baseline: '' }, /baseline/],
    [{ engine: ['static'] }, /Unrecognized key|engine/],
  ])('rejects %j with a readable error', (input, message) => {
    expect(() => resolveOptions(input as never)).toThrow(/^Invalid a11yOptions: /);
    expect(() => resolveOptions(input as never)).toThrow(message);
  });

  it('rejects unknown engine keys and lists the known ones', () => {
    expect(() => resolveOptions({ engines: ['static', 'axe'] })).toThrow(
      /unknown engine "axe"\. Use static, keyboard, states/,
    );
  });
});

describe('scanConfig', () => {
  it('applies the screenshot setting over the config file value', () => {
    const options = resolveOptions({
      config: { output: { dir: 'x', screenshots: true }, timeoutMs: 1000 },
    });
    expect(scanConfig(options)).toEqual({
      output: { dir: 'x', screenshots: false },
      timeoutMs: 1000,
    });
    expect(scanConfig(resolveOptions({ screenshots: true })).output).toEqual({ screenshots: true });
  });
});
