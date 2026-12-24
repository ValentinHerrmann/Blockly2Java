import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert';
import worker from '../cors-proxy-worker/worker.js';

const P = 'https://proxy.example/';

/** Sends a request through the worker; returns [response, contacted URL or null]. */
async function send(method, path) {
  const f = mock.method(globalThis, 'fetch', async () => new Response('ok'));
  const res = await worker.fetch(new Request(P + path, { method }));
  return [res, f.mock.calls[0]?.arguments[0] ?? null];
}

describe('CORS proxy worker', () => {
  afterEach(() => mock.restoreAll());

  it('accepts git smart-HTTP requests', async () => {
    const [refs, refsUrl] = await send('GET', 'github.com/u/r.git/info/refs?service=git-upload-pack');
    assert.strictEqual(refs.status, 200);
    assert.strictEqual(refsUrl, 'https://github.com/u/r.git/info/refs?service=git-upload-pack');
    mock.restoreAll();
    const [, pushUrl] = await send('POST', 'git.school.example:3000/u/r/git-receive-pack');
    assert.strictEqual(pushUrl, 'https://git.school.example:3000/u/r/git-receive-pack');
  });

  it('rejects everything else without contacting the target', async () => {
    for (const [method, path] of [
      ['GET', ''],
      ['GET', 'example.com/'],
      ['GET', 'example.com/info/refs'],
      ['GET', 'example.com/info/refs?service=other'],
      ['GET', 'example.com/r/git-upload-pack'],
      ['DELETE', 'example.com/r/git-upload-pack'],
      ['POST', 'example.com/login'],
      ['POST', 'http://example.com/r/git-upload-pack'],
      ['POST', '127.0.0.1/r/git-upload-pack'],
      ['POST', '2130706433/r/git-upload-pack'],
      ['POST', '[::1]/r/git-upload-pack'],
      ['POST', 'localhost/r/git-upload-pack'],
      ['POST', 'user:pw@example.com/r/git-upload-pack'],
    ]) {
      const [res, url] = await send(method, path);
      assert.strictEqual(res.status, 403, `${method} ${path}`);
      assert.strictEqual(url, null);
      mock.restoreAll();
    }
  });

  it('forwards only git headers and neutralises the response', async () => {
    const f = mock.method(globalThis, 'fetch', async () => new Response('<script>', {
      status: 401, headers: { 'content-type': 'text/html', 'set-cookie': 'a=b' },
    }));
    const res = await worker.fetch(new Request(P + 'example.com/r/info/refs?service=git-upload-pack', {
      headers: { authorization: 'Basic x', cookie: 'c=d', 'x-other': '1' },
    }));
    assert.deepStrictEqual([...f.mock.calls[0].arguments[1].headers.keys()], ['authorization']);
    assert.strictEqual(res.status, 401);
    assert.match(res.headers.get('content-type'), /^text\/plain/);
    assert.strictEqual(res.headers.get('set-cookie'), null);
    assert.strictEqual(res.headers.get('x-content-type-options'), 'nosniff');
    assert.strictEqual(res.headers.get('access-control-allow-origin'), '*');
  });

  it('follows redirects of renamed repositories, but not to other pages', async () => {
    const path = 'example.com/r/info/refs?service=git-upload-pack';
    for (const [url, status] of [
      ['https://example.com/new/info/refs?service=git-upload-pack', 200],
      ['https://victim.example/page.html', 502],
    ]) {
      const upstream = new Response('content');
      Object.defineProperties(upstream, { redirected: { value: true }, url: { value: url } });
      mock.method(globalThis, 'fetch', async () => upstream);
      const res = await worker.fetch(new Request(P + path));
      assert.strictEqual(res.status, status, url);
      assert.strictEqual((await res.text()).includes('content'), status === 200);
      mock.restoreAll();
    }
  });

  it('keeps git content types', async () => {
    const type = 'application/x-git-upload-pack-advertisement';
    mock.method(globalThis, 'fetch', async () => new Response('x', { headers: { 'content-type': type } }));
    const res = await worker.fetch(new Request(P + 'example.com/r/info/refs?service=git-upload-pack'));
    assert.strictEqual(res.headers.get('content-type'), type);
  });
});
