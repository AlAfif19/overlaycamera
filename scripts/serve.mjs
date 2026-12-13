// Local static server that applies the same headers as vercel.json, so CSP and
// Permissions-Policy problems show up before deploying. Camera works on
// http://localhost (a secure context). Usage: npm run dev  [PORT=5173 HOST=127.0.0.1]

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT) || 5173;
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// Same files Vercel won't deploy (.vercelignore) are not served either.
const PRIVATE = /^\/(?:scripts|tests|node_modules)(?:\/|$)|\/\.|^\/package(?:-lock)?\.json$|\.md$/i;

const vercel = JSON.parse(await readFile(resolve(ROOT, 'vercel.json'), 'utf8'));
const rules = (vercel.headers ?? []).map(({ source, headers }) => ({
  pattern: new RegExp(`^${source}$`),
  headers,
}));

createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  try {
    const decoded = decodeURIComponent(pathname);
    const file = resolve(ROOT, `.${decoded.endsWith('/') ? `${decoded}index.html` : decoded}`);
    if (!file.startsWith(ROOT + sep) || PRIVATE.test(decoded)) throw Object.assign(new Error(), { code: 'ENOENT' });

    const body = await readFile(file);
    res.setHeader('Content-Type', MIME[extname(file).toLowerCase()] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-cache');
    for (const rule of rules) {
      if (rule.pattern.test(pathname)) for (const { key, value } of rule.headers) res.setHeader(key, value);
    }
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (err) {
    const missing = err.code === 'ENOENT' || err.code === 'EISDIR' || err instanceof URIError;
    res.statusCode = missing ? 404 : 500;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end(missing ? 'Not found' : 'Server error');
    if (!missing) console.error(err);
  }
  console.log(`${res.statusCode} ${req.method} ${pathname}`);
}).listen(PORT, HOST, () => {
  console.log(`Photo Tracer: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
});
