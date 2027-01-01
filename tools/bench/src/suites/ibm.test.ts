import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IBM_ENGINE, ibmFindings, ibmTier, locateIbmEngine, withoutEndPunctuation } from './ibm.js';
import type { IbmRawResult } from './ibm-page.js';

const page = { url: 'http://127.0.0.1:4173/visual/x.html', state: 'default', viewport: 'desktop' };

const raw = (over: Partial<IbmRawResult> = {}): IbmRawResult => ({
  ruleId: 'style_highcontrast_visible',
  reasonId: 'Manual_1',
  level: 'VIOLATION',
  outcome: 'FAIL',
  xpath: '/html[1]/body[1]/form[1]/input[1]',
  selector: '#signup-email',
  message: 'Confirm Windows high contrast mode is supported.',
  checkpoints: ['1.4.11'],
  ...over,
});

describe('ibmTier', () => {
  it('maps IBM levels and outcomes to tiers', () => {
    expect(ibmTier('VIOLATION', 'FAIL')).toBe('violation');
    expect(ibmTier('RECOMMENDATION', 'FAIL')).toBe('likely');
    expect(ibmTier('VIOLATION', 'POTENTIAL')).toBe('needs-review');
    expect(ibmTier('VIOLATION', 'MANUAL')).toBe('needs-review');
    expect(ibmTier('RECOMMENDATION', 'POTENTIAL')).toBe('needs-review');
  });

  it('leaves out passes and information', () => {
    expect(ibmTier('VIOLATION', 'PASS')).toBeUndefined();
    expect(ibmTier('INFORMATION', 'FAIL')).toBeUndefined();
    expect(ibmTier('INFORMATION', 'MANUAL')).toBeUndefined();
  });
});

describe('ibmFindings', () => {
  it('builds a finding with IBM’s criteria, the selector and the evidence', () => {
    const [f] = ibmFindings([raw()], page);
    expect(f).toMatchObject({
      ruleId: 'ibm/style_highcontrast_visible',
      engine: IBM_ENGINE,
      tier: 'violation',
      wcag: ['1.4.11'],
      page,
      target: { selector: '#signup-email' },
      evidence: { data: { xpath: '/html[1]/body[1]/form[1]/input[1]', reasonId: 'Manual_1' } },
    });
    expect(f?.message).toMatch(/^IBM Equal Access \(style_highcontrast_visible\): Confirm/);
  });

  it('keeps only WCAG success criteria from the checkpoints', () => {
    const [f] = ibmFindings([raw({ checkpoints: ['1.4.11', '502.3.1', '1.4.11', '2.4.7'] })], page);
    expect(f?.wcag).toEqual(['1.4.11', '2.4.7']);
  });

  it('falls back to IBM’s path when the element did not resolve', () => {
    const result = raw();
    delete result.selector;
    const [f] = ibmFindings([result], page);
    expect(f?.target.selector).toBe('/html[1]/body[1]/form[1]/input[1]');
  });

  it('asks a question ending with a question mark for what IBM wants checked', () => {
    const [f] = ibmFindings([raw({ outcome: 'MANUAL' })], page);
    expect(f?.tier).toBe('needs-review');
    expect(f?.question).toBe(
      'IBM Equal Access asks a person to check this element: Confirm Windows high contrast mode is supported. Does the element have this problem?',
    );
  });

  it('keeps one finding per rule and element, the most certain tier', () => {
    const found = ibmFindings(
      [raw({ outcome: 'POTENTIAL' }), raw({ reasonId: 'Fail_1' }), raw({ outcome: 'PASS' })],
      page,
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.tier).toBe('violation');
  });

  it('drops passes and information results', () => {
    expect(
      ibmFindings([raw({ outcome: 'PASS' }), raw({ level: 'INFORMATION', outcome: 'FAIL' })], page),
    ).toEqual([]);
  });
});

describe('withoutEndPunctuation', () => {
  it('trims trailing full stops, question marks and exclamation marks', () => {
    expect(withoutEndPunctuation('Check it.')).toBe('Check it');
    expect(withoutEndPunctuation('Really?!')).toBe('Really');
    expect(withoutEndPunctuation('No end')).toBe('No end');
    expect(withoutEndPunctuation('...')).toBe('');
  });

  it('handles a long adversarial string in linear time', () => {
    const text = '.'.repeat(100_000) + 'a' + '.'.repeat(100_000);
    expect(withoutEndPunctuation(text)).toBe('.'.repeat(100_000) + 'a');
  });
});

describe('locateIbmEngine', () => {
  it('uses the path given with --ibm-engine', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ibm-engine-'));
    const file = join(dir, 'ace.js');
    writeFileSync(file, 'var ace;');
    expect(locateIbmEngine(file, () => '/elsewhere/ace.js')).toEqual({ path: file });
  });

  it('refuses a given path that does not exist', () => {
    expect(() => locateIbmEngine('/no/such/dir/ace.js')).toThrow(/doesn't exist/);
  });

  it('finds the installed package', () => {
    expect(locateIbmEngine(undefined, (id) => `/repo/node_modules/${id}`)).toEqual({
      path: '/repo/node_modules/accessibility-checker-engine/ace.js',
    });
  });

  it('skips the adapter with the reason when the package is not installed', () => {
    const where = locateIbmEngine(undefined, () => {
      throw new Error('Cannot find module');
    });
    expect(where).toEqual({ skipped: expect.stringMatching(/not installed.*--ibm-engine/) });
  });
});
