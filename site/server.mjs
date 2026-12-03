// Production server: Astro's standalone handler (static pages first, then the API routes), behind one extra rule.
// A request for www.<domain> gets a 301 to https://<domain> on the same path and query, so search engines
// see one host. The host comes from the request, so the rule needs no setting; the proxy only sends this
// container the domains configured for it, and a www domain must be one of them for the rule to apply.
import http from 'node:http';
import { fileURLToPath } from 'node:url';

export function wwwRedirect(headers, url) {
  const forwarded = headers['x-forwarded-host'];
  const host = (forwarded ? String(forwarded).split(',')[0] : (headers.host ?? '')).trim().toLowerCase();
  const name = host.replace(/:\d+$/, '');
  if (!name.startsWith('www.') || name.length <= 4) return null;
  return `https://${name.slice(4)}${url}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.env.ASTRO_NODE_AUTOSTART = 'disabled';
  const { handler } = await import('./dist/server/entry.mjs');
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '0.0.0.0';
  const server = http.createServer((req, res) => {
    const location = wwwRedirect(req.headers, req.url ?? '/');
    if (location) {
      res.writeHead(301, { Location: location, 'Cache-Control': 'public, max-age=3600' });
      res.end();
      return;
    }
    handler(req, res);
  });
  server.listen(port, host, () => console.log(`Server listening on http://${host}:${port}`));
}
