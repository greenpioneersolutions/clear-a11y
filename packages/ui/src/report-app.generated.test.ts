import { bundleReportApp } from '../scripts/bundle-report-app.mjs';
import { REPORT_APP_JS } from './report-app.generated.js';

describe('REPORT_APP_JS', () => {
  it('matches a fresh bundle (run `pnpm nx run ui:bundle-report-app` after changing the app)', async () => {
    expect(REPORT_APP_JS).toBe(await bundleReportApp());
  }, 60_000);

  it('cannot break out of an inline <script>', () => {
    expect(REPORT_APP_JS).not.toMatch(/<\/script|<script|<!--/i);
  });

  it('is plain ASCII, so U+2028 and U+2029 cannot end a JavaScript string', () => {
    expect(/^\p{ASCII}*$/u.test(REPORT_APP_JS)).toBe(true);
  });

  it('stays small', () => {
    expect(REPORT_APP_JS.length).toBeLessThan(60_000);
  });
});
