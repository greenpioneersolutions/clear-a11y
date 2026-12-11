import type { ReportAppData } from '@clear-a11y/ui';

/** The JSON the report embeds for its app. `[^<]*` also proves the JSON holds no raw "<". */
export function reportData(html: string): ReportAppData {
  const match = /<script type="application\/json" id="ca-report-data">([^<]*)<\/script>/.exec(html);
  if (!match) throw new Error('report.html has no ca-report-data block (or it contains a raw "<")');
  return JSON.parse(match[1] as string) as ReportAppData;
}
