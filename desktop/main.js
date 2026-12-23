const { app, BrowserWindow, shell } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

let localServer = null;
let localPort = 0;
let mainWindow = null;

function getWwwRoot() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'www')
    : path.resolve(__dirname, '../www');
}

function startEmbeddedServer() {
  return new Promise((resolve, reject) => {
    const wwwRoot = getWwwRoot();
    const srv = http.createServer(async (req, res) => {
      try {
        const parsed = new URL(req.url || '/', 'http://127.0.0.1');

        if (parsed.pathname === '/__local_proxy') {
          const target = parsed.searchParams.get('url');
          if (!target || !/^https?:\/\//i.test(target)) {
            res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Invalid URL');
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
        const full = path.resolve(wwwRoot, rel);
        if (!full.startsWith(wwwRoot) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
        fs.createReadStream(full).pipe(res);
      } catch (err) {
        if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Local proxy error: ' + err.message);
      }
    });

    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      localServer = srv;
      localPort = srv.address().port;
      resolve(localPort);
    });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 780,
    minWidth: 390,
    minHeight: 620,
    title: '学财助手 Pro',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#0f172a',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadURL(`http://127.0.0.1:${localPort}/index.html`);
  mainWindow.on('closed', () => { mainWindow = null; });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    await startEmbeddedServer();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    try { localServer?.close(); } catch {}
  });
}
