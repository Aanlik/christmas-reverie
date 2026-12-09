import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';

const PORT = Number(process.env.PORT || 3001);
const DATA_DIR = process.env.DATA_DIR || '/data/memories';
const INDEX_FILE = path.join(DATA_DIR, 'index.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const MAX_ITEMS = 25;
const MAX_BYTES = 20 * 1024 * 1024;

const EXT_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MIME_BY_EXT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

await fs.mkdir(DATA_DIR, { recursive: true });

async function readIndex() {
  try {
    const raw = await fs.readFile(INDEX_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeIndex(items) {
  const tmp = `${INDEX_FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(items, null, 2), 'utf8');
  await fs.rename(tmp, INDEX_FILE);
}

async function readSettings() {
  try {
    const raw = await fs.readFile(SETTINGS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function writeSettings(settings) {
  const tmp = `${SETTINGS_FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(settings, null, 2), 'utf8');
  await fs.rename(tmp, SETTINGS_FILE);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBodyBuffer(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sanitizeId(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok\n');
      return;
    }

    if (req.method === 'GET' && pathname === '/api/settings') {
      const settings = await readSettings();
      sendJson(res, 200, settings);
      return;
    }

    if (req.method === 'PUT' && pathname === '/api/settings') {
      const buf = await readBodyBuffer(req, 64 * 1024);
      let payload;
      try {
        payload = JSON.parse(buf.toString('utf8'));
      } catch {
        sendJson(res, 400, { error: 'Invalid settings JSON' });
        return;
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        sendJson(res, 400, { error: 'Settings must be an object' });
        return;
      }
      await writeSettings(payload);
      sendJson(res, 200, payload);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/memories') {
      const items = await readIndex();
      items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
      sendJson(
        res,
        200,
        items.map((item) => ({
          id: item.id,
          title: item.title,
          note: item.note,
          date: item.date,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          mimeType: item.mimeType,
          imageUrl: `/api/memories/${encodeURIComponent(item.id)}/image`,
        }))
      );
      return;
    }

    const imageMatch = pathname.match(/^\/api\/memories\/([^/]+)\/image$/);
    if (req.method === 'GET' && imageMatch) {
      const id = sanitizeId(decodeURIComponent(imageMatch[1]));
      const items = await readIndex();
      const entry = items.find((i) => i.id === id);
      if (!entry) {
        sendJson(res, 404, { error: 'Not found' });
        return;
      }
      const filePath = path.join(DATA_DIR, entry.filename);
      const buf = await fs.readFile(filePath);
      const ext = path.extname(entry.filename).slice(1).toLowerCase();
      res.writeHead(200, {
        'Content-Type': entry.mimeType || MIME_BY_EXT[ext] || 'image/png',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Content-Length': buf.length,
      });
      res.end(buf);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/memories') {
      const buf = await readBodyBuffer(req, MAX_BYTES + 256 * 1024);
      let payload;
      try {
        payload = JSON.parse(buf.toString('utf8'));
      } catch {
        sendJson(res, 400, { error: 'Invalid JSON body' });
        return;
      }

      const items = await readIndex();
      if (items.length >= MAX_ITEMS) {
        sendJson(res, 409, { error: 'Max 25 memories reached' });
        return;
      }

      const dataUrl = String(payload.dataUrl || '');
      const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i);
      if (!m) {
        sendJson(res, 400, { error: 'Invalid image dataUrl' });
        return;
      }
      const mimeType = m[1].toLowerCase();
      const ext = EXT_BY_MIME[mimeType];
      const imgBuf = Buffer.from(m[2], 'base64');
      if (imgBuf.length === 0 || imgBuf.length > MAX_BYTES) {
        sendJson(res, 400, { error: 'Image size out of range' });
        return;
      }

      const id =
        sanitizeId(payload.id) ||
        `mem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const filename = `${id}.${ext}`;
      await fs.writeFile(path.join(DATA_DIR, filename), imgBuf);

      const now = Date.now();
      const record = {
        id,
        filename,
        mimeType,
        title: String(payload.title || 'Winter Memory').slice(0, 80),
        note: String(payload.note || '').slice(0, 1000),
        date:
          typeof payload.date === 'string'
            ? payload.date.slice(0, 32)
            : new Date().toISOString().slice(0, 10),
        createdAt:
          typeof payload.createdAt === 'number' ? payload.createdAt : now,
        updatedAt: now,
      };
      const filtered = items.filter((i) => i.id !== id);
      filtered.push(record);
      await writeIndex(filtered);

      sendJson(res, 201, {
        ...record,
        imageUrl: `/api/memories/${encodeURIComponent(id)}/image`,
      });
      return;
    }

    const itemMatch = pathname.match(/^\/api\/memories\/([^/]+)$/);
    if (itemMatch) {
      const id = sanitizeId(decodeURIComponent(itemMatch[1]));
      const items = await readIndex();
      const idx = items.findIndex((i) => i.id === id);

      if (req.method === 'PATCH') {
        if (idx < 0) {
          sendJson(res, 404, { error: 'Not found' });
          return;
        }
        const buf = await readBodyBuffer(req, 128 * 1024);
        const patch = JSON.parse(buf.toString('utf8'));
        const cur = items[idx];
        items[idx] = {
          ...cur,
          title:
            typeof patch.title === 'string'
              ? patch.title.slice(0, 80)
              : cur.title,
          note:
            typeof patch.note === 'string'
              ? patch.note.slice(0, 1000)
              : cur.note,
          date:
            typeof patch.date === 'string'
              ? patch.date.slice(0, 32)
              : cur.date,
          updatedAt: Date.now(),
        };
        await writeIndex(items);
        sendJson(res, 200, items[idx]);
        return;
      }

      if (req.method === 'DELETE') {
        if (idx >= 0) {
          const [removed] = items.splice(idx, 1);
          await writeIndex(items);
          await fs.rm(path.join(DATA_DIR, removed.filename), { force: true });
        }
        sendJson(res, 200, { ok: true });
        return;
      }
    }

    if (req.method === 'DELETE' && pathname === '/api/memories') {
      const items = await readIndex();
      for (const item of items) {
        await fs.rm(path.join(DATA_DIR, item.filename), { force: true });
      }
      await writeIndex([]);
      sendJson(res, 200, { ok: true });
      return;
    }

    sendJson(res, 404, { error: 'Route not found' });
  } catch (err) {
    if (err && err.message === 'PAYLOAD_TOO_LARGE') {
      sendJson(res, 413, { error: 'Payload too large' });
      return;
    }
    sendJson(res, 500, { error: 'Internal server error' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Memory API listening on :${PORT}, data dir: ${DATA_DIR}`);
});
