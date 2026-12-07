// POST /api/admin/photo { name, type, data (base64) } - a product photo, already squared and compressed
// by the dashboard. Saved to public/products/ in the GitHub repository (the website's own image
// folder); it goes live with the next Publish. "[skip ci]" stops every photo from starting a build.
import { fail, json } from '../../_lib/http.js';
import { body, route } from '../../_lib/admin/perms.js';
import { audit } from '../../_lib/db.js';

const NAME = /^[a-z0-9][a-z0-9-]{0,80}\.(webp|jpg)$/;

export const onRequestPost = route('products', async (ctx, user) => {
  const { env } = ctx;
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return fail('not_configured', 'Photo upload is not set up (GITHUB_TOKEN and GITHUB_REPO in Cloudflare).', 503);
  const { body: b, response } = await body(ctx, 3 * 1024 * 1024);
  if (response) return response;
  const name = String(b.name || '').toLowerCase();
  if (!NAME.test(name)) return fail('bad_request', 'Photo name must be lowercase letters, digits and dashes, ending in .webp or .jpg.');
  const data = String(b.data || '');
  if (!/^[A-Za-z0-9+/]+=*$/.test(data) || data.length > 2_800_000) return fail('bad_request', 'The photo is too large (2 MB at most after compression).');
  const head = atob(data.slice(0, 16));
  const isWebp = head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WEBP';
  const isJpeg = head.charCodeAt(0) === 0xff && head.charCodeAt(1) === 0xd8;
  if (!(name.endsWith('.webp') ? isWebp : isJpeg)) return fail('bad_request', 'That file is not a WebP/JPEG photo.');

  const path = `public/products/${name}`;
  const api = `https://api.github.com/repos/${env.GITHUB_REPO}/contents/${path}`;
  const headers = { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'onemore-dashboard', 'X-GitHub-Api-Version': '2022-11-28' };
  const branch = env.GITHUB_BRANCH || 'main';
  const existing = await fetch(`${api}?ref=${branch}`, { headers });
  const sha = existing.ok ? (await existing.json()).sha : undefined;
  const put = await fetch(api, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: `Product photo ${name} (from the dashboard) [skip ci]`, content: data, branch, ...(sha ? { sha } : {}) }),
  });
  if (!put.ok) {
    console.error('GitHub photo upload failed', put.status, await put.text().catch(() => ''));
    return fail('upstream_down', put.status === 401 || put.status === 403 ? 'GitHub refused the upload: the GitHub token has expired or lacks access.' : `GitHub did not accept the photo (${put.status}).`, 502);
  }
  await audit(env.DB, { user: user.email, action: 'photo_uploaded', entity: 'photo', entityId: name, detail: { replaced: !!sha } }).run();
  return json({ ok: true, name, replaced: !!sha, expires: put.headers.get('github-authentication-token-expiration') || '' });
});
