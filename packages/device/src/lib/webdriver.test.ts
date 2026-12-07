import { createWebDriverClient, isRecord } from './webdriver.js';

interface Recorded {
  url: string;
  method: string;
  body: unknown;
  headers: Record<string, string>;
  signal: AbortSignal | null | undefined;
}

/** A fetch that records requests and answers each with the next queued reply. */
function fakeFetch(replies: { status?: number; body: string }[]) {
  const calls: Recorded[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    // The client always sends headers as a plain object.
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({
      url,
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      headers,
      signal: init?.signal,
    });
    const reply = replies.shift() ?? { body: JSON.stringify({ value: null }) };
    return new Response(reply.body, { status: reply.status ?? 200 });
  };
  return { calls, fetch: fetchFn };
}

const json = (value: unknown, status = 200) => ({ status, body: JSON.stringify(value) });

describe('createWebDriverClient', () => {
  it('trims trailing slashes from the base URL and returns `value`', async () => {
    const f = fakeFetch([json({ value: { ready: true } })]);
    const client = createWebDriverClient('http://127.0.0.1:4723///', f.fetch, 5000);
    await expect(client.get('/status')).resolves.toEqual({ ready: true });
    expect(f.calls[0].url).toBe('http://127.0.0.1:4723/status');
    expect(f.calls[0].method).toBe('GET');
    expect(f.calls[0].body).toBeUndefined();
  });

  it('sends every request with a timeout signal', async () => {
    const f = fakeFetch([json({ value: null })]);
    await createWebDriverClient('http://a.test', f.fetch, 5000).get('/status');
    expect(f.calls[0].signal).toBeInstanceOf(AbortSignal);
    expect(f.calls[0].signal?.aborted).toBe(false);
  });

  it('creates a session with W3C capabilities and remembers its id', async () => {
    const f = fakeFetch([
      json({ value: { sessionId: 'abc', capabilities: { platformName: 'Android', udid: 'u1' } } }),
    ]);
    const client = createWebDriverClient('http://a.test/', f.fetch, 5000);
    const created = await client.newSession({ platformName: 'Android' });
    expect(created).toEqual({ id: 'abc', capabilities: { platformName: 'Android', udid: 'u1' } });
    expect(client.sessionId).toBe('abc');
    expect(f.calls[0]).toMatchObject({
      url: 'http://a.test/session',
      method: 'POST',
      body: { capabilities: { alwaysMatch: { platformName: 'Android' }, firstMatch: [{}] } },
    });
    expect(f.calls[0].headers['content-type']).toMatch(/application\/json/);
  });

  it('uses the newSession timeout for that request only', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    try {
      const f = fakeFetch([json({ value: { sessionId: 's1' } }), json({ value: 'PORTRAIT' })]);
      const client = createWebDriverClient('http://a.test', f.fetch, 5000);
      await client.newSession({}, { timeoutMs: 600_000 });
      await client.get('/session/s1/orientation');
      expect(timeout.mock.calls.map((c) => c[0])).toEqual([600_000, 5000]);
    } finally {
      timeout.mockRestore();
    }
  });

  it('accepts a legacy top-level sessionId', async () => {
    const f = fakeFetch([json({ sessionId: 'old', value: { platformName: 'iOS' } })]);
    const created = await createWebDriverClient('http://a.test', f.fetch, 5000).newSession({});
    expect(created).toEqual({ id: 'old', capabilities: { platformName: 'iOS' } });
  });

  it('fails when the server returns no session id', async () => {
    const f = fakeFetch([json({ value: { capabilities: {} } })]);
    await expect(
      createWebDriverClient('http://a.test', f.fetch, 5000).newSession({}),
    ).rejects.toThrow('Appium: session not created: the response had no session id');
  });

  it('executes scripts on the session with the arguments wrapped in an array', async () => {
    const f = fakeFetch([
      json({ value: { sessionId: 's1', capabilities: {} } }),
      json({ value: { model: 'Pixel 8' } }),
    ]);
    const client = createWebDriverClient('http://a.test', f.fetch, 5000);
    await client.newSession({});
    await expect(client.execute('mobile: deviceInfo', { a: 1 })).resolves.toEqual({
      model: 'Pixel 8',
    });
    expect(f.calls[1]).toMatchObject({
      url: 'http://a.test/session/s1/execute/sync',
      method: 'POST',
      body: { script: 'mobile: deviceInfo', args: [{ a: 1 }] },
    });
  });

  it('passes an empty argument object when execute gets none', async () => {
    const f = fakeFetch([json({ value: { sessionId: 's1' } }), json({ value: null })]);
    const client = createWebDriverClient('http://a.test', f.fetch, 5000);
    await client.newSession({});
    await client.execute('mobile: performAccessibilityAudit');
    expect(f.calls[1].body).toEqual({ script: 'mobile: performAccessibilityAudit', args: [{}] });
  });

  it('refuses to execute before a session exists', async () => {
    const f = fakeFetch([]);
    await expect(
      createWebDriverClient('http://a.test', f.fetch, 5000).execute('x'),
    ).rejects.toThrow('Appium: no session: call newSession first');
    expect(f.calls).toHaveLength(0);
  });

  it('posts and deletes with the right methods', async () => {
    const f = fakeFetch([json({ value: null }), json({ value: null })]);
    const client = createWebDriverClient('http://a.test', f.fetch, 5000);
    await client.post('/session/s1/orientation', { orientation: 'LANDSCAPE' });
    await client.delete('/session/s1');
    expect(f.calls[0]).toMatchObject({
      method: 'POST',
      url: 'http://a.test/session/s1/orientation',
      body: { orientation: 'LANDSCAPE' },
    });
    expect(f.calls[1]).toMatchObject({ method: 'DELETE', url: 'http://a.test/session/s1' });
    expect(f.calls[1].body).toBeUndefined();
  });

  it('posts an empty object when no body is given', async () => {
    const f = fakeFetch([json({ value: null })]);
    await createWebDriverClient('http://a.test', f.fetch, 5000).post('/session/s1/back');
    expect(f.calls[0].body).toEqual({});
  });

  it('returns null for an empty successful body', async () => {
    const f = fakeFetch([{ status: 200, body: '' }]);
    await expect(
      createWebDriverClient('http://a.test', f.fetch, 5000).delete('/session/s1'),
    ).resolves.toBeNull();
  });

  describe('errors', () => {
    it('formats a W3C error on a non-2xx response', async () => {
      const f = fakeFetch([
        json(
          { value: { error: 'no such element', message: 'An element could not be located' } },
          404,
        ),
      ]);
      await expect(createWebDriverClient('http://a.test', f.fetch, 5000).get('/x')).rejects.toThrow(
        'Appium: no such element: An element could not be located',
      );
    });

    it('treats a `value.error` on a 200 response as an error', async () => {
      const f = fakeFetch([json({ value: { error: 'unknown error', message: 'boom' } })]);
      await expect(createWebDriverClient('http://a.test', f.fetch, 5000).get('/x')).rejects.toThrow(
        'Appium: unknown error: boom',
      );
    });

    it('names the HTTP status when a non-2xx body is not JSON', async () => {
      const f = fakeFetch([{ status: 502, body: 'Bad gateway' }]);
      await expect(createWebDriverClient('http://a.test', f.fetch, 5000).get('/x')).rejects.toThrow(
        'Appium: HTTP 502: Bad gateway',
      );
    });

    it('names the HTTP status when a non-2xx JSON body has no error', async () => {
      const f = fakeFetch([json({ value: null }, 500)]);
      await expect(createWebDriverClient('http://a.test', f.fetch, 5000).get('/x')).rejects.toThrow(
        /^Appium: HTTP 500: /,
      );
    });

    it('rejects a successful response that is not JSON', async () => {
      const f = fakeFetch([{ status: 200, body: '<html>not appium</html>' }]);
      await expect(
        createWebDriverClient('http://a.test', f.fetch, 5000).get('/status'),
      ).rejects.toThrow('Appium: invalid response: <html>not appium</html>');
    });

    it('lets network failures through', async () => {
      const failing: typeof fetch = async () => {
        throw new TypeError('fetch failed');
      };
      await expect(
        createWebDriverClient('http://a.test', failing, 5000).get('/status'),
      ).rejects.toThrow('fetch failed');
    });
  });
});

describe('isRecord', () => {
  it('is true only for plain objects', () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord([])).toBe(false);
    expect(isRecord(null)).toBe(false);
    expect(isRecord('x')).toBe(false);
  });
});
