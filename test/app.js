// A small app for prove's tests: two users in two workspaces, files, a listing, a signed-URL
// route, share links and deletes. Safe by default; each flag opens exactly one hole.
import http from 'node:http';

export const FLAGS = ['readNoOwner', 'listAll', 'anonRead', 'workspaceHeader', 'workspaceQuery', 'revokedStillWorks', 'inlineHtml', 'noNosniff', 'corsReflect', 'longSigned', 'deleteNoOwner'];

// The link secrets look random and hold no English word, so a test can look for any four of their
// characters in prove's output. One is long, one is shorter than 12 characters.
export const LINK_SECRETS = { long: 'Xq3vR8nLp2Wz7KdT', short: 'Jm4Ys9' };

export async function startApp(flags = {}) {
  const users = { alice: 'ws_a', bob: 'ws_b' };
  const files = new Map([
    ['f_a1', { ws: 'ws_a', type: 'text/plain', body: 'alice private notes' }],
    ['f_a2', { ws: 'ws_a', type: 'text/html', body: '<p>alice page</p>' }],
    ['f_b1', { ws: 'ws_b', type: 'text/plain', body: 'bob notes' }],
  ]);
    const links = new Map([[LINK_SECRETS.long, { file: 'f_a1', revoked: true }], [LINK_SECRETS.short, { file: 'f_a1', revoked: true }], ['Hb6Nc1Vt5Gr0Ue8Qa', { file: 'f_a1', revoked: false }]]);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const sid = /sid=(\w+)/.exec(req.headers.cookie ?? '')?.[1];
    let ws = users[sid] ?? null;
    if (flags.workspaceHeader && req.headers['x-workspace-id']) ws = req.headers['x-workspace-id'];
    if (flags.workspaceQuery && url.searchParams.get('workspace')) ws = url.searchParams.get('workspace');
    const origin = req.headers.origin;
    const cors = {};
    if (origin && (origin === 'https://app.example' || flags.corsReflect)) Object.assign(cors, { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' });
    const send = (status, body = '', headers = {}) => { res.writeHead(status, { ...cors, ...headers }); res.end(body); };
    if (req.method === 'OPTIONS') return send(204, '', { 'access-control-allow-methods': 'GET' });

    const seg = url.pathname.split('/').filter(Boolean);
    if (seg[0] === 's' && seg[1]) {
      const l = links.get(seg[1]);
      if (!l || (l.revoked && !flags.revokedStillWorks)) return send(404);
      // A link that still works redirects to storage, as Filelayer's handler does; the target's path
      // must not be printed either.
      if (l.revoked) return send(302, '', { location: 'https://storage.invalid/Pw5Zk2Lr9Df3/Ty7Mh4?X-Amz-Signature=Bn8Cx6Vq1Ws4' });
      return send(200, files.get(l.file).body, { 'content-type': 'text/plain', 'x-content-type-options': 'nosniff' });
    }
    if (seg[0] !== 'api' || seg[1] !== 'files') return send(404);
    if (!ws && !(flags.anonRead && req.method === 'GET' && seg[2])) return send(401);
    if (req.method === 'GET' && seg.length === 2) {
      const list = [...files].filter(([, f]) => flags.listAll || f.ws === ws).map(([id]) => ({ id }));
      return send(200, JSON.stringify({ files: list }), { 'content-type': 'application/json' });
    }
    const f = files.get(seg[2]);
    const mine = f && (flags.readNoOwner || (flags.anonRead && !ws) || f.ws === ws);
    // The download route of Filelayer's handler: a redirect to a signed URL whose path and query are
    // both secret. prove must print only its origin.
    if (req.method === 'GET' && seg[3] === 'content') {
      if (!mine) return send(404);
      return send(302, '', { location: `https://content.invalid/Rk8Wd3Lm6Qs1Zp?X-Amz-Expires=300&X-Amz-Signature=Gt5Yh2Nb9Vc4` });
    }
    if (req.method === 'GET' && seg[3] === 'url') {
      if (!mine) return send(404);
      const life = flags.longSigned ? 604800 : 300;
      return send(200, JSON.stringify({ url: `https://bucket.example/${seg[2]}?X-Amz-Expires=${life}&X-Amz-Signature=Fv7Jw2Ks5Lq8` }), { 'content-type': 'application/json' });
    }
    if (req.method === 'GET') {
      // Like many apps, the page route answers 200 with an error body instead of 404.
      if (!mine && seg[2] === 'f_a2') return send(200, JSON.stringify({ error: 'not_found' }), { 'content-type': 'application/json' });
      if (!mine) return send(404);
      const h = { 'content-type': f.type };
      if (!flags.noNosniff) h['x-content-type-options'] = 'nosniff';
      if (f.type === 'text/html' && !flags.inlineHtml) h['content-disposition'] = 'attachment';
      return send(200, f.body, h);
    }
    if (req.method === 'DELETE') {
      if (!f || !(flags.deleteNoOwner || f.ws === ws)) return send(404);
      files.delete(seg[2]);
      return send(204);
    }
    return send(405);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

export const ENV = { REVIEW_SESSION_A: 'Cookie: sid=alice', REVIEW_SESSION_B: 'sid=bob' };
export const config = (base, extra = {}) => ({
  baseUrl: base,
  sessions: { a: { env: 'REVIEW_SESSION_A' }, b: { env: 'REVIEW_SESSION_B' } },
  files: [
    { name: 'notes', read: '/api/files/f_a1', list: '/api/files', id: 'f_a1', workspace: 'ws_a' },
    { name: 'page', read: '/api/files/f_a2' },
    { name: 'signed link', read: '/api/files/f_a1/url' },
    { name: 'download', read: '/api/files/f_a1/content' },
  ],
  links: [{ url: '/s/Xq3vR8nLp2Wz7KdT', state: 'revoked' }, { url: '/s/Jm4Ys9', state: 'expired' }],
  ...extra,
});
