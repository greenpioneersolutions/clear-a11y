import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const APP_DIRS = ['components', 'report-app'];
const RAW_HTML = /dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|document\.write/;

describe('report app source', () => {
  const files = APP_DIRS.flatMap((dir) =>
    readdirSync(join(import.meta.dirname, dir), { recursive: true })
      .map(String)
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
      .map((f) => join(import.meta.dirname, dir, f)),
  );

  it('has files to check', () => {
    expect(files.length).toBeGreaterThan(5);
  });

  it.each(files)('%s never writes raw HTML (page text must stay text)', (file) => {
    expect(readFileSync(file, 'utf-8')).not.toMatch(RAW_HTML);
  });
});
