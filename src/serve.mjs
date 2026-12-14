// =============================================================================
//  Локальный запуск сайта с онлайн-записью и админкой:
//      npm install          (один раз)
//      npm run dev          → http://localhost:8080   админка: /admin/
//  Работает как на Netlify: статические файлы из site/, API из netlify/functions/api.mjs,
//  хранилище — локальный эмулятор Netlify Blobs (папка .netlify-local/blobs).
//  Пароль админки локально: переменная ADMIN_PASSWORD или «scarlett-local-admin».
// =============================================================================
import { createServer } from 'node:http';
import { readFile, stat, mkdir } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { BlobsServer } from '@netlify/blobs/server';
import { setEnvironmentContext } from '@netlify/blobs';

const ROOT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = join(ROOT_DIR, 'site');
const PORT = Number(process.env.PORT) || 8080;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

// --- локальное хранилище Netlify Blobs ---
const blobsDir = process.env.BLOBS_DIR || join(ROOT_DIR, '.netlify-local', 'blobs');
await mkdir(blobsDir, { recursive: true });
const token = randomBytes(16).toString('hex');
const blobs = new BlobsServer({ directory: blobsDir, token });
const { port: blobsPort } = await blobs.start();
const blobsURL = `http://127.0.0.1:${blobsPort}`;
setEnvironmentContext({ edgeURL: blobsURL, uncachedEdgeURL: blobsURL, siteID: 'local-site', token });

if (!process.env.ADMIN_PASSWORD) process.env.ADMIN_PASSWORD = 'scarlett-local-admin';
const { default: api } = await import('../netlify/functions/api.mjs');

async function resolveFile(urlPath) {
  const safe = normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '');
  if (safe.startsWith('..')) return null;
  let file = join(SITE, safe);
  try {
    const s = await stat(file);
    if (s.isDirectory()) file = join(file, 'index.html');
    await stat(file);
    return file;
  } catch {
    return null;
  }
}

async function handleApi(req, res, url) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  const request = new Request(url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
  const response = await api(request, { ip: req.socket.remoteAddress || '127.0.0.1' });
  const out = {};
  response.headers.forEach((v, k) => { if (k !== 'set-cookie') out[k] = v; });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) out['set-cookie'] = cookies;
  res.writeHead(response.status, out);
  res.end(Buffer.from(await response.arrayBuffer()));
  console.log(`${req.method} ${url.pathname} → ${response.status}`);
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    const file = await resolveFile(url.pathname);
    if (!file) {
      res.writeHead(404, { 'content-type': TYPES['.html'] }).end(await readFile(join(SITE, '404.html')));
      return;
    }
    const type = TYPES[extname(file).toLowerCase()] || 'application/octet-stream';
    let body = await readFile(file);
    const headers = { 'content-type': type, 'cache-control': 'no-cache', vary: 'Accept-Encoding' };
    // Сжатие текста, как на Netlify (brotli)
    if (/text|javascript|json|xml|svg/.test(type) && /\bbr\b/.test(req.headers['accept-encoding'] || '')) {
      body = brotliCompressSync(body);
      headers['content-encoding'] = 'br';
    }
    res.writeHead(200, headers);
    res.end(body);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('server error');
  }
}).listen(PORT, () => {
  console.log(`Сайт:    http://localhost:${PORT}`);
  console.log(`Админка: http://localhost:${PORT}/admin/   пароль: ${process.env.ADMIN_PASSWORD}`);
  console.log(`Данные:  ${blobsDir}   (Ctrl+C — остановить)`);
});
