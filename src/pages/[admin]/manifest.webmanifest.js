// "Add to home screen" for the dashboard: opens straight into /admin/ like an app.
import { SHOW_PRICES, url } from '../../lib/env.js';

export function getStaticPaths() {
  return SHOW_PRICES ? [{ params: { admin: 'admin' } }] : [];
}

export function GET() {
  const body = {
    name: 'oneMore dashboard',
    short_name: 'oneMore admin',
    start_url: url('/admin/'),
    scope: url('/admin/'),
    display: 'standalone',
    background_color: '#f4f4f1',
    theme_color: '#f4f4f1',
    icons: [
      { src: url('/icon-192.png'), sizes: '192x192', type: 'image/png' },
      { src: url('/icon-512.png'), sizes: '512x512', type: 'image/png' },
    ],
  };
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/manifest+json' } });
}
