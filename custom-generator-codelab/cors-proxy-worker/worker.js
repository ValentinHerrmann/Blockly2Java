/**
 * Cloudflare Worker – CORS proxy for Blockly2Java git operations.
 *
 * isomorphic-git sends requests in the form:
 *   https://<worker-host>/<git-host>/<path>?<query>
 *
 * The worker reconstructs the target URL, forwards the request including its
 * Authorization header, and adds the necessary CORS response headers so the
 * browser accepts the response.
 *
 * It is not a general-purpose proxy: only the three git smart-HTTP requests
 * (info/refs, git-upload-pack, git-receive-pack) over https are forwarded,
 * and responses are never served as HTML or script from this origin.
 *
 * Deploy with:
 *   npx wrangler deploy
 *
 * Then set CORS_PROXY_URL=https://<worker-name>.<account>.workers.dev
 * in your build environment before running `npm run build`.
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  // The wildcard does not cover Authorization, so it is listed explicitly.
  'Access-Control-Allow-Headers': '*, Authorization',
  'Access-Control-Expose-Headers': '*',
  'Access-Control-Max-Age': '86400',
};

const FORWARDED_HEADERS = [
  'accept', 'authorization', 'content-encoding', 'content-type', 'git-protocol', 'user-agent',
];

const GIT_SERVICES = ['git-upload-pack', 'git-receive-pack'];

function textResponse(message, status) {
  return new Response(message, {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

/** Whether the URL is one of the three git smart-HTTP requests. */
function isGitUrl(method, { pathname, searchParams }) {
  if (method === 'GET') {
    return pathname.endsWith('/info/refs') && GIT_SERVICES.includes(searchParams.get('service'));
  }
  return method === 'POST' && GIT_SERVICES.some((service) => pathname.endsWith('/' + service));
}

/**
 * Returns the https URL for a git smart-HTTP request, or null for anything
 * else (other paths, IP addresses, single-label hosts, embedded credentials).
 */
function getGitTarget(method, requestUrl) {
  const url = new URL(requestUrl);
  if (!isGitUrl(method, url)) return null;

  let target;
  try {
    target = new URL('https://' + url.pathname.slice(1) + url.search);
  } catch {
    return null;
  }
  if (target.username || target.password) return null;
  if (!/^([a-z0-9-]+\.)+[a-z][a-z0-9-]*$/.test(target.hostname)) return null;
  return target.href;
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const targetUrl = getGitTarget(request.method, request.url);
    if (!targetUrl) {
      return textResponse('Only git requests are supported', 403);
    }

    const fwdHeaders = new Headers();
    for (const name of FORWARDED_HEADERS) {
      const value = request.headers.get(name);
      if (value !== null) fwdHeaders.set(name, value);
    }

    let proxyResponse;
    try {
      // Redirects are followed for renamed repositories. Authorization is
      // dropped on cross-origin redirects, see wrangler.toml.
      proxyResponse = await fetch(targetUrl, {
        method: request.method,
        headers: fwdHeaders,
        body: request.method === 'POST' ? request.body : undefined,
        redirect: 'follow',
      });
    } catch (err) {
      return textResponse('Proxy error: ' + err.message, 502);
    }

    // A redirect must not turn this into a proxy for arbitrary pages.
    if (proxyResponse.redirected && !isGitUrl(request.method, new URL(proxyResponse.url))) {
      return textResponse('Redirect to a non-git URL', 502);
    }

    const resHeaders = new Headers(proxyResponse.headers);
    resHeaders.delete('set-cookie');
    for (const [name, value] of Object.entries(CORS_HEADERS)) {
      resHeaders.set(name, value);
    }
    // Other people's content must not run on this domain.
    if (!/^application\/x-git-/i.test(resHeaders.get('content-type') ?? '')) {
      resHeaders.set('Content-Type', 'text/plain; charset=utf-8');
    }
    resHeaders.set('X-Content-Type-Options', 'nosniff');
    resHeaders.set('Content-Security-Policy', "default-src 'none'; sandbox");

    return new Response(proxyResponse.body, {
      status: proxyResponse.status,
      statusText: proxyResponse.statusText,
      headers: resHeaders,
    });
  },
};
