import { parseAllowlist } from '@clear-a11y/browser';
import { assertLandedOnTarget } from './egress.js';

const lookup = async (host: string) => (host === 'public.test' ? ['93.184.216.34'] : ['10.0.0.1']);

describe('assertLandedOnTarget', () => {
  it('accepts pages that end on an allowed target', async () => {
    await expect(
      assertLandedOnTarget('https://public.test/a', { allowlist: [], lookup }),
    ).resolves.toBeUndefined();
    await expect(
      assertLandedOnTarget('http://127.0.0.1:8080/x', {
        allowlist: parseAllowlist('http://127.0.0.1:8080'),
      }),
    ).resolves.toBeUndefined();
  });

  it('reports a redirect away from the allowed targets', async () => {
    await expect(
      assertLandedOnTarget('https://other.example/', {
        allowlist: parseAllowlist('https://staging.example'),
      }),
    ).rejects.toThrow(
      /ended outside the allowed targets: https:\/\/other\.example\/ is not in ALLOWED_TARGETS/,
    );
    await expect(
      assertLandedOnTarget('http://internal.test/', { allowlist: [], lookup }),
    ).rejects.toThrow(/private/);
  });

  it('names the guard block from this navigation, not an older one', async () => {
    const session = {
      egress: {
        blocked: [
          { target: 'old:1', reason: 'old reason', at: '2026-12-04T10:00:00.000Z' },
          { target: '10.0.0.1:80', reason: 'new reason', at: '2026-12-04T10:00:05.000Z' },
        ],
      },
    };
    await expect(
      assertLandedOnTarget(
        'chrome-error://chromewebdata/',
        { allowlist: [] },
        session,
        '2026-12-04T10:00:04.000Z',
      ),
    ).rejects.toThrow('navigation blocked by the egress guard: new reason');
    await expect(
      assertLandedOnTarget(
        'chrome-error://chromewebdata/',
        { allowlist: [] },
        session,
        '2026-12-04T10:00:06.000Z',
      ),
    ).rejects.toThrow(/ended outside the allowed targets/);
  });
});
