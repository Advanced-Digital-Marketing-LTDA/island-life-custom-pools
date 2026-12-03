// Production server: Astro's standalone handler (static pages first, then the API routes), behind one extra rule.
// A request for www.<domain> gets a 301 to https://<domain> on the same path and query, so search engines see
// one host. <domain> is the host of SITE_URL (the Dockerfile keeps the build's value in the image), never the
// request's own Host header, so the redirect can only ever lead to the site's own address.
import http from 'node:http';
import { fileURLToPath } from 'node:url';

export function wwwRedirect(headers, url, siteHost) {
  const forwarded = headers['x-forwarded-host'];
  const host = (forwarded ? String(forwarded).split(',')[0] : (headers.host ?? '')).trim().toLowerCase().replace(/:\d+$/, '');
  if (host !== `www.${siteHost}`) return null;
  const origin = `https://${siteHost}`;
  const target = new URL(url, origin);
  if (target.origin !== origin) throw new TypeError(`Not a path on the site: ${url}`);
  return target.href;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const site = new URL(process.env.SITE_URL ?? '');
  if (site.protocol !== 'https:') throw new Error('SITE_URL must be the public https address, for example https://islandlifecustompools.com');
  process.env.ASTRO_NODE_AUTOSTART = 'disabled';
  const { handler } = await import('./dist/server/entry.mjs');
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '0.0.0.0';
  const server = http.createServer((req, res) => {
    let location;
    try {
      location = wwwRedirect(req.headers, req.url ?? '/', site.hostname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad request.');
      return;
    }
    if (location) {
      res.writeHead(301, { Location: location, 'Cache-Control': 'public, max-age=3600' });
      res.end();
      return;
    }
    handler(req, res);
  });
  server.listen(port, host, () => console.log(`Server listening on http://${host}:${port}`));
}
