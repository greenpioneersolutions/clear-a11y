import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadAttachment } from './attachments.js';
import { exportTickets } from './export.js';
import { redact } from './http.js';
import { keyLabel, keyMarker, TRACKING_LABEL } from './ticket.js';
import { config, diffOf, fakeFetch, finding, report } from '../test/samples.js';

const a = finding();
const b = finding({ target: { selector: '#q' } });
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

async function reportDir(findings = [a]) {
  const dir = await mkdtemp(join(tmpdir(), 'tickets-'));
  await mkdir(join(dir, 'artifacts'));
  await writeFile(join(dir, 'artifacts', 'pay.png'), PNG);
  await writeFile(join(dir, 'report.json'), JSON.stringify(report(findings)));
  return dir;
}
const noSleep = async () => undefined;

describe('GitHub Issues (mocked HTTP)', () => {
  const env = { GH_TOKEN_TEST: 'ghp_secretvalue123' };
  const cfg = {
    tracker: 'github' as const,
    github: { repo: 'acme/web', tokenEnv: 'GH_TOKEN_TEST' },
  };

  it('lists by label, skips existing issues, creates the rest with labels and assignee', async () => {
    const { fetch, calls } = fakeFetch([
      [
        'GET',
        '/repos/acme/web/issues?labels=clear-a11y&state=all&per_page=100&page=1',
        () => ({
          json: [
            {
              number: 3,
              html_url: 'https://github.com/acme/web/issues/3',
              state: 'open',
              body: `x\n${keyMarker(a.id)}`,
            },
            { number: 4, html_url: 'u', state: 'open', body: keyMarker(b.id), pull_request: {} },
            { number: 5, html_url: 'u', state: 'open', body: 'no marker' },
          ],
        }),
      ],
      [
        'POST',
        '/repos/acme/web/issues',
        () => ({
          status: 201,
          json: {
            number: 9,
            html_url: 'https://github.com/acme/web/issues/9',
            state: 'open',
            labels: [{ name: 'clear-a11y' }, { name: 'accessibility' }],
          },
        }),
      ],
    ]);
    const result = await exportTickets({
      json: JSON.stringify(report([a, b])),
      config: { ...cfg, assignee: 'octo-dev' },
      create: true,
      env,
      fetch,
      sleep: noSleep,
    });
    expect(result.plan.actions.map((x) => [x.kind, x.result?.id ?? x.existing?.id])).toEqual([
      ['skip', '#3'],
      ['create', '#9'],
    ]);
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.headers['authorization']).toBe('Bearer ghp_secretvalue123');
    expect(post.headers['x-github-api-version']).toBe('2022-11-28');
    const body = post.body as {
      title: string;
      body: string;
      labels: string[];
      assignees: string[];
    };
    expect(body.labels).toEqual([TRACKING_LABEL, 'accessibility']);
    expect(body.assignees).toEqual(['octo-dev']);
    expect(body.body).toContain(keyMarker(b.id));
    expect(body.body).toContain('**WCAG:**');
  });

  it('warns when GitHub drops the tracking label', async () => {
    const { fetch } = fakeFetch([
      ['GET', '/issues?', () => ({ json: [] })],
      [
        'POST',
        '/issues',
        () => ({ status: 201, json: { number: 9, html_url: 'u', state: 'open', labels: [] } }),
      ],
    ]);
    const result = await exportTickets({
      json: JSON.stringify(report([a])),
      config: cfg,
      create: true,
      env,
      fetch,
    });
    expect(result.plan.actions[0]!.notes?.[0]).toMatch(/dropped the "clear-a11y" label/);
  });

  it('pages through more than 100 issues', async () => {
    const page = (n: number, count: number) =>
      Array.from({ length: count }, (_, i) => ({
        number: n * 1000 + i,
        html_url: 'u',
        state: 'closed',
        body: keyMarker(`k${n}${i}`),
      }));
    const { fetch, calls } = fakeFetch([
      ['GET', /&page=1$/, () => ({ json: page(1, 100) })],
      ['GET', /&page=2$/, () => ({ json: page(2, 3) })],
    ]);
    const result = await exportTickets({
      json: JSON.stringify(report([a])),
      config: cfg,
      env,
      fetch,
    });
    expect(calls).toHaveLength(2);
    expect(result.plan.existingCount).toBe(103);
    expect(result.dryRun).toBe(true);
  });

  it('comments on and closes issues a diff marks fixed', async () => {
    const { fetch, calls } = fakeFetch([
      [
        'GET',
        '/issues?',
        () => ({ json: [{ number: 3, html_url: 'u', state: 'open', body: keyMarker(a.id) }] }),
      ],
      ['POST', '/issues/3/comments', () => ({ status: 201, json: {} })],
      ['PATCH', '/issues/3', () => ({ json: { number: 3, state: 'closed' } })],
    ]);
    await exportTickets({
      json: JSON.stringify(diffOf(report([a]), report([]))),
      config: cfg,
      create: true,
      closeResolved: true,
      env,
      fetch,
    });
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      'GET /repos/acme/web/issues',
      'POST /repos/acme/web/issues/3/comments',
      'PATCH /repos/acme/web/issues/3',
    ]);
    expect((calls[1]!.body as { body: string }).body).toContain(
      'a run diff marks this finding fixed',
    );
    expect(calls[2]!.body).toEqual({ state: 'closed', state_reason: 'completed' });
  });

  it('never puts the token in an error, and retries once after 429', async () => {
    let n = 0;
    const { fetch } = fakeFetch([
      [
        'GET',
        '/issues?',
        () =>
          ++n === 1
            ? { status: 429, headers: { 'retry-after': '1' } }
            : { status: 401, text: 'Bad credentials for ghp_secretvalue123' },
      ],
    ]);
    const err = await exportTickets({
      json: JSON.stringify(report([a])),
      config: cfg,
      env,
      fetch,
      sleep: noSleep,
    }).catch((e: Error) => e);
    expect(n).toBe(2);
    expect(String(err)).toMatch(/GitHub: GET \/repos\/acme\/web\/issues.* returned 401/);
    expect(String(err)).not.toContain('ghp_secretvalue123');
    expect(String(err)).toContain('***');
  });
});

describe('Jira Cloud (mocked HTTP)', () => {
  const env = { JIRA_EMAIL: 'bot@example.com', JIRA_API_TOKEN: 'jira-secret-token' };
  const cfg = {
    tracker: 'jira' as const,
    jira: { baseUrl: 'https://acme.atlassian.net', project: 'A11Y' },
  };

  it('searches with JQL, creates an ADF issue with labels and uploads the screenshot', async () => {
    const dir = await reportDir();
    const { fetch, calls } = fakeFetch([
      ['POST', '/rest/api/3/search/jql', () => ({ json: { issues: [], isLast: true } })],
      [
        'POST',
        /\/rest\/api\/3\/issue$/,
        () => ({ status: 201, json: { id: '10001', key: 'A11Y-7' } }),
      ],
      ['POST', '/rest/api/3/issue/A11Y-7/attachments', () => ({ json: [{ id: '1' }] })],
    ]);
    const result = await exportTickets({
      json: JSON.stringify(report([a])),
      inputPath: join(dir, 'report.json'),
      config: cfg,
      create: true,
      env,
      fetch,
    });
    expect(result.plan.actions[0]!.result).toMatchObject({
      id: 'A11Y-7',
      url: 'https://acme.atlassian.net/browse/A11Y-7',
    });
    const [search, create, upload] = calls;
    expect(search!.headers['authorization']).toBe(
      `Basic ${Buffer.from('bot@example.com:jira-secret-token').toString('base64')}`,
    );
    expect((search!.body as { jql: string }).jql).toBe(
      'project = "A11Y" AND labels = "clear-a11y"',
    );
    const fields = (create!.body as { fields: Record<string, unknown> }).fields;
    expect(fields['project']).toEqual({ key: 'A11Y' });
    expect(fields['issuetype']).toEqual({ name: 'Bug' });
    expect(fields['labels']).toEqual([TRACKING_LABEL, 'accessibility', keyLabel(a.id)]);
    expect(fields['description']).toMatchObject({ type: 'doc', version: 1 });
    expect(JSON.stringify(fields['description'])).toContain('attached to this ticket');
    expect(upload!.headers['x-atlassian-token']).toBe('no-check');
    expect(upload!.body).toBeInstanceOf(FormData);
    const file = (upload!.body as FormData).get('file') as File;
    expect(file.name).toBe('pay.png');
  });

  it('finds existing issues by key label across pages, and transitions resolved ones to done', async () => {
    const { fetch, calls } = fakeFetch([
      [
        'POST',
        '/search/jql',
        (c) =>
          (c.body as { nextPageToken?: string }).nextPageToken
            ? {
                json: {
                  issues: [
                    {
                      key: 'A11Y-2',
                      fields: {
                        labels: [keyLabel(a.id)],
                        status: { statusCategory: { key: 'new' } },
                      },
                    },
                  ],
                  isLast: true,
                },
              }
            : {
                json: {
                  issues: [{ key: 'A11Y-1', fields: { labels: ['clear-a11y'], status: {} } }],
                  nextPageToken: 'p2',
                  isLast: false,
                },
              },
      ],
      ['POST', '/issue/A11Y-2/comment', () => ({ status: 201, json: {} })],
      [
        'GET',
        '/issue/A11Y-2/transitions',
        () => ({
          json: {
            transitions: [
              { id: '11', name: 'In Progress', to: { statusCategory: { key: 'indeterminate' } } },
              { id: '31', name: 'Done', to: { statusCategory: { key: 'done' } } },
            ],
          },
        }),
      ],
      ['POST', '/issue/A11Y-2/transitions', () => ({ status: 204 })],
    ]);
    const result = await exportTickets({
      json: JSON.stringify(diffOf(report([a]), report([]))),
      config: cfg,
      create: true,
      closeResolved: true,
      env,
      fetch,
    });
    expect(result.plan.actions.map((x) => [x.kind, x.existing?.id, x.error])).toEqual([
      ['close', 'A11Y-2', undefined],
    ]);
    expect(calls.at(-1)!.body).toEqual({ transition: { id: '31' } });
    const comment = calls.find((c) => c.url.endsWith('/comment'))!.body as {
      body: { type: string };
    };
    expect(comment.body.type).toBe('doc');
  });

  it('records a failed action and goes on, with the token redacted', async () => {
    const { fetch } = fakeFetch([
      ['POST', '/search/jql', () => ({ json: { issues: [], isLast: true } })],
      [
        'POST',
        /\/issue$/,
        (c) =>
          JSON.stringify(c.body).includes('#q')
            ? { status: 201, json: { key: 'A11Y-9' } }
            : { status: 400, text: '{"errors":{"assignee":"bad"},"echo":"jira-secret-token"}' },
      ],
    ]);
    const result = await exportTickets({
      json: JSON.stringify(report([a, b])),
      config: cfg,
      create: true,
      env,
      fetch,
    });
    const [first, second] = result.plan.actions;
    expect(first!.error).toMatch(/returned 400/);
    expect(first!.error).not.toContain('jira-secret-token');
    expect(second!.result?.id).toBe('A11Y-9');
  });
});

describe('Azure DevOps (mocked HTTP)', () => {
  const env = { AZURE_DEVOPS_TOKEN: 'ado-pat-secret' };
  const cfg = {
    tracker: 'azure-devops' as const,
    azureDevOps: {
      orgUrl: 'https://dev.azure.com/acme',
      project: 'Web Shop',
      areaPath: 'Web Shop\\A11y',
    },
  };

  it('queries with WIQL, uploads the screenshot and creates a Bug with Repro Steps and tags', async () => {
    const dir = await reportDir([a, b]);
    const { fetch, calls } = fakeFetch([
      ['POST', '/_apis/wit/wiql', () => ({ json: { workItems: [{ id: 41 }] } })],
      [
        'POST',
        '/_apis/wit/workitemsbatch',
        () => ({
          json: {
            value: [
              {
                id: 41,
                fields: {
                  'System.Tags': `clear-a11y; ${keyLabel(a.id)}`,
                  'System.State': 'Active',
                },
              },
            ],
          },
        }),
      ],
      [
        'POST',
        '/_apis/wit/attachments',
        () => ({
          status: 201,
          json: { id: 'att', url: 'https://dev.azure.com/acme/_apis/wit/attachments/att' },
        }),
      ],
      [
        'POST',
        '/_apis/wit/workitems/$Bug',
        () => ({
          json: {
            id: 42,
            _links: { html: { href: 'https://dev.azure.com/acme/Web%20Shop/_workitems/edit/42' } },
          },
        }),
      ],
    ]);
    const result = await exportTickets({
      json: JSON.stringify(report([a, b])),
      inputPath: join(dir, 'report.json'),
      config: cfg,
      create: true,
      env,
      fetch,
    });
    expect(result.plan.actions.map((x) => [x.kind, x.result?.id ?? x.existing?.id])).toEqual([
      ['skip', '41'],
      ['create', '42'],
    ]);
    const wiql = calls[0]!;
    expect(wiql.url).toBe('https://dev.azure.com/acme/Web%20Shop/_apis/wit/wiql?api-version=7.1');
    expect(wiql.headers['authorization']).toBe(
      `Basic ${Buffer.from(':ado-pat-secret').toString('base64')}`,
    );
    expect((wiql.body as { query: string }).query).toContain("[System.Tags] CONTAINS 'clear-a11y'");
    const upload = calls.find((c) => c.url.includes('/attachments'))!;
    expect(upload.url).toContain('fileName=pay.png');
    expect(upload.headers['content-type']).toBe('application/octet-stream');
    const create = calls.at(-1)!;
    expect(create.headers['content-type']).toBe('application/json-patch+json');
    const ops = create.body as { path: string; value: unknown }[];
    const op = (path: string) => ops.find((o) => o.path === path)?.value;
    expect(op('/fields/Microsoft.VSTS.TCM.ReproSteps')).toEqual(
      expect.stringContaining('<h3>Evidence</h3>'),
    );
    expect(op('/fields/System.Tags')).toBe(`clear-a11y; accessibility; ${keyLabel(b.id)}`);
    expect(op('/fields/System.AreaPath')).toBe('Web Shop\\A11y');
    expect(op('/relations/-')).toMatchObject({
      rel: 'AttachedFile',
      url: 'https://dev.azure.com/acme/_apis/wit/attachments/att',
    });
  });

  it('comments and sets the closed state for resolved work items; Description for other types', async () => {
    const { fetch, calls } = fakeFetch([
      ['POST', '/wiql', () => ({ json: { workItems: [{ id: 41 }] } })],
      [
        'POST',
        '/workitemsbatch',
        () => ({
          json: {
            value: [{ id: 41, fields: { 'System.Tags': keyLabel(a.id), 'System.State': 'New' } }],
          },
        }),
      ],
      ['POST', '/workItems/41/comments', () => ({ json: {} })],
      ['PATCH', '/workitems/41', () => ({ json: { id: 41 } })],
    ]);
    await exportTickets({
      json: JSON.stringify(diffOf(report([a]), report([]))),
      config: {
        ...cfg,
        azureDevOps: { ...cfg.azureDevOps, closedState: 'Done', workItemType: 'Task' },
      },
      create: true,
      closeResolved: true,
      env,
      fetch,
    });
    const comment = calls.find((c) => c.url.includes('/comments'))!;
    expect(comment.url).toContain('api-version=7.1-preview.4');
    expect((comment.body as { text: string }).text).toContain(
      '<p>Clear A11Y: a run diff marks this finding fixed',
    );
    expect(calls.at(-1)!.body).toEqual([
      { op: 'add', path: '/fields/System.State', value: 'Done' },
    ]);
  });
});

describe('screenshots from an untrusted report', () => {
  it('only reads image files inside the report folder', async () => {
    const dir = await reportDir();
    const ok = await loadAttachment({ source: 'artifacts/pay.png', findingId: 'f' }, dir);
    expect(typeof ok === 'object' && ok.fileName).toBe('pay.png');
    await writeFile(join(dir, '..', 'secret-outside.png'), PNG);
    await symlink(join(dir, '..', 'secret-outside.png'), join(dir, 'artifacts', 'link.png'));
    for (const [source, reason] of [
      ['../secret-outside.png', /leaves the report folder/],
      ['artifacts/link.png', /leaves the report folder/],
      ['/etc/passwd', /not relative/],
      ['report.json', /not a PNG/],
      ['artifacts/missing.png', /not found/],
      ['data:text/html;base64,PGI+', /not a PNG/],
    ] as const)
      expect(await loadAttachment({ source, findingId: 'f' }, dir)).toMatch(reason);
    const inline = await loadAttachment(
      { source: `data:image/png;base64,${PNG.toString('base64')}`, findingId: 'f' },
      undefined,
    );
    expect(typeof inline === 'object' && inline.fileName).toBe('finding-f.png');
  });

  it('redacts secrets in raw, Basic and colon-prefixed Base64 forms', () => {
    const s = 'tok-12345';
    const b64 = Buffer.from(s).toString('base64');
    const colon = Buffer.from(`:${s}`).toString('base64');
    expect(redact(`a ${s} b ${b64} c ${colon}`, [s])).toBe('a *** b *** c ***');
  });
});

describe('config validation', () => {
  it('needs the tracker settings and https URLs', () => {
    expect(() => config({ jira: { baseUrl: 'http://acme.atlassian.net' } })).toThrow(/https URL/);
    expect(() => config({ github: { tokenEnv: 'not a var' } })).toThrow(
      /environment variable name/,
    );
  });
  it('reports missing tracker settings', async () => {
    await expect(
      exportTickets({ json: JSON.stringify(report([a])), config: { tracker: 'github' }, env: {} }),
    ).rejects.toThrow(/tickets\.github\.repo/);
    await expect(
      exportTickets({ json: JSON.stringify(report([a])), config: { tracker: 'jira' }, env: {} }),
    ).rejects.toThrow(/tickets\.jira\.baseUrl/);
  });
});
