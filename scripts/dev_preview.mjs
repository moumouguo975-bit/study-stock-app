import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WWW_ROOT = path.resolve(__dirname, '../www');
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// 仅绑定本机 127.0.0.1（不监听公网），用于电脑预览时绕过浏览器 CORS（模拟安卓 CapacitorHttp 行为）
const server = http.createServer(async (req, res) => {
  try {
    const parsed = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

    if (parsed.pathname === '/__local_proxy') {
      const target = parsed.searchParams.get('url');
      if (!target || !/^https?:\/\//i.test(target)) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Invalid target URL');
        return;
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': '*'
        });
        res.end();
        return;
      }
      const fwdHeaders = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
      };
      const rawH = parsed.searchParams.get('h');
      if (rawH) {
        try { Object.assign(fwdHeaders, JSON.parse(rawH)); } catch {}
      }
      if (req.headers.range) fwdHeaders.Range = req.headers.range;
      if (req.headers['content-type'] && !fwdHeaders['Content-Type']) {
        fwdHeaders['Content-Type'] = req.headers['content-type'];
      }

      let reqBody;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const bodyChunks = [];
        for await (const ch of req) bodyChunks.push(ch);
        reqBody = Buffer.concat(bodyChunks);
      }

      const upstream = await fetch(target, {
        method: req.method,
        headers: fwdHeaders,
        body: reqBody,
        signal: AbortSignal.timeout(60000)
      });
      const outHeaders = {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream'
      };
      for (const k of ['content-length', 'content-range', 'accept-ranges']) {
        const v = upstream.headers.get(k);
        if (v) outHeaders[k] = v;
      }
      res.writeHead(upstream.status, outHeaders);
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.end(buf);
      return;
    }

    const rel = parsed.pathname === '/' ? 'index.html' : parsed.pathname.replace(/^\/+/, '');
    const full = path.resolve(WWW_ROOT, rel);
    if (!full.startsWith(WWW_ROOT) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  } catch (err) {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Proxy error: ' + err.message);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Local preview running strictly on http://127.0.0.1:${PORT}`);
});
