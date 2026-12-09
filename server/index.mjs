import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const AUDIO_CHUNK_BYTES = 256 * 1024;

const PORT = Number(process.env.PORT || 3001);
const DATA_DIR = process.env.DATA_DIR || '/data/memories';
const INDEX_FILE = path.join(DATA_DIR, 'index.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const WISHES_FILE = path.join(DATA_DIR, 'wishes.json');
const CONSTELLATIONS_FILE = path.join(DATA_DIR, 'constellations.json');
const AUDIO_META_FILE = path.join(DATA_DIR, 'audio.json');
const MAX_ITEMS = 25;
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_AUDIO_BYTES = 30 * 1024 * 1024;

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

const AUDIO_EXT_BY_MIME = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/wave': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'audio/webm': 'webm',
};

await fs.mkdir(DATA_DIR, { recursive: true });

let cachedIndex = null;

async function readIndex() {
  if (cachedIndex) {
    return [...cachedIndex];
  }
  try {
    const raw = await fs.readFile(INDEX_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    cachedIndex = Array.isArray(parsed) ? parsed : [];
    return [...cachedIndex];
  } catch {
    cachedIndex = [];
    return [];
  }
}

async function writeIndex(items) {
  const tmp = `${INDEX_FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(items, null, 2), 'utf8');
  await fs.rename(tmp, INDEX_FILE);
  cachedIndex = [...items];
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

async function readJsonArray(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeJsonAtomic(filePath, data) {
  const tmp = `${filePath}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmp, filePath);
}

async function readAudioMeta() {
  try {
    const raw = await fs.readFile(AUDIO_META_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function removeExistingAudioFiles() {
  const meta = await readAudioMeta();
  if (meta && typeof meta.filename === 'string') {
    await fs.rm(path.join(DATA_DIR, path.basename(meta.filename)), { force: true });
  }
  await fs.rm(AUDIO_META_FILE, { force: true });
}

const thumbInFlight = new Map();

function getThumbPath(id) {
  return path.join(DATA_DIR, `${id}.thumb.jpg`);
}

async function ensureThumb(id, origPath) {
  const thumbPath = getThumbPath(id);
  try {
    await fs.access(thumbPath);
    return thumbPath;
  } catch {
    // Generate below
  }
  if (thumbInFlight.has(id)) {
    return thumbInFlight.get(id);
  }
  const job = (async () => {
    const tmpThumb = `${thumbPath}.tmp.jpg`;
    try {
      await execFileAsync(
        'ffmpeg',
        ['-y', '-i', origPath, '-vf', "scale='min(380,iw)':-2", '-q:v', '6', tmpThumb],
        { timeout: 15000 }
      );
      await fs.rename(tmpThumb, thumbPath);
      return thumbPath;
    } catch {
      await fs.rm(tmpThumb, { force: true }).catch(() => {});
      return null;
    } finally {
      thumbInFlight.delete(id);
    }
  })();
  thumbInFlight.set(id, job);
  return job;
}

async function optimizeAudioFile(srcPath, targetPath) {
  const tmpOut = `${targetPath}.tmp.m4a`;
  try {
    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', srcPath, '-vn', '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-movflags', '+faststart', tmpOut],
      { timeout: 45000 }
    );
    const stat = await fs.stat(tmpOut);
    if (stat.size > 0) {
      await fs.rename(tmpOut, targetPath);
      return stat.size;
    }
    await fs.rm(tmpOut, { force: true }).catch(() => {});
    return null;
  } catch {
    await fs.rm(tmpOut, { force: true }).catch(() => {});
    return null;
  }
}

async function optimizeExistingAudioOnBoot() {
  const meta = await readAudioMeta();
  if (!meta || !meta.filename || meta.optimized) return;
  const srcPath = path.join(DATA_DIR, path.basename(meta.filename));
  try {
    await fs.access(srcPath);
  } catch {
    return;
  }
  const targetFilename = 'custom-audio.m4a';
  const targetPath = path.join(DATA_DIR, targetFilename);
  const newSize = await optimizeAudioFile(srcPath, targetPath);
  if (newSize && newSize > 0) {
    if (meta.filename !== targetFilename) {
      await fs.rm(srcPath, { force: true }).catch(() => {});
    }
    await writeJsonAtomic(AUDIO_META_FILE, {
      ...meta,
      filename: targetFilename,
      mimeType: 'audio/mp4',
      size: newSize,
      optimized: true,
      updatedAt: Date.now(),
    });
  }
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

    if (req.method === 'GET' && pathname === '/api/wishes') {
      const wishes = await readJsonArray(WISHES_FILE);
      sendJson(res, 200, wishes);
      return;
    }

    if (req.method === 'PUT' && pathname === '/api/wishes') {
      const buf = await readBodyBuffer(req, 256 * 1024);
      let payload;
      try {
        payload = JSON.parse(buf.toString('utf8'));
      } catch {
        sendJson(res, 400, { error: 'Invalid wishes JSON' });
        return;
      }
      if (!Array.isArray(payload)) {
        sendJson(res, 400, { error: 'Wishes must be an array' });
        return;
      }
      const clean = payload
        .filter((w) => w && typeof w === 'object' && typeof w.text === 'string')
        .slice(0, 100)
        .map((w) => ({
          id: sanitizeId(w.id) || `wish_${Date.now()}`,
          text: String(w.text).slice(0, 120),
          createdAt: typeof w.createdAt === 'number' ? w.createdAt : Date.now(),
        }));
      await writeJsonAtomic(WISHES_FILE, clean);
      sendJson(res, 200, clean);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/constellations') {
      const items = await readJsonArray(CONSTELLATIONS_FILE);
      sendJson(res, 200, items);
      return;
    }

    if (req.method === 'PUT' && pathname === '/api/constellations') {
      const buf = await readBodyBuffer(req, 1024 * 1024);
      let payload;
      try {
        payload = JSON.parse(buf.toString('utf8'));
      } catch {
        sendJson(res, 400, { error: 'Invalid constellations JSON' });
        return;
      }
      if (!Array.isArray(payload)) {
        sendJson(res, 400, { error: 'Constellations must be an array' });
        return;
      }
      const clean = payload
        .filter(
          (c) =>
            c &&
            typeof c === 'object' &&
            Array.isArray(c.points) &&
            typeof c.color === 'string'
        )
        .slice(0, 50)
        .map((c) => ({
          id: sanitizeId(c.id) || `const_${Date.now()}`,
          points: c.points
            .filter(
              (p) =>
                Array.isArray(p) &&
                p.length === 3 &&
                p.every((n) => typeof n === 'number' && Number.isFinite(n))
            )
            .slice(0, 500),
          color: String(c.color).slice(0, 32),
          createdAt: typeof c.createdAt === 'number' ? c.createdAt : Date.now(),
        }));
      await writeJsonAtomic(CONSTELLATIONS_FILE, clean);
      sendJson(res, 200, clean);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/audio/meta') {
      const meta = await readAudioMeta();
      if (!meta || !meta.filename) {
        sendJson(res, 200, { exists: false });
        return;
      }
      try {
        await fs.access(path.join(DATA_DIR, path.basename(meta.filename)));
        sendJson(res, 200, {
          exists: true,
          originalName: meta.originalName || 'custom-audio',
          mimeType: meta.mimeType || 'audio/mpeg',
          size: meta.size || 0,
          updatedAt: meta.updatedAt || Date.now(),
          url: '/api/audio',
        });
      } catch {
        sendJson(res, 200, { exists: false });
      }
      return;
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/api/audio') {
      const meta = await readAudioMeta();
      if (!meta || !meta.filename) {
        if (req.method === 'HEAD') {
          res.writeHead(404);
          res.end();
        } else {
          sendJson(res, 404, { error: 'No custom audio uploaded' });
        }
        return;
      }
      const filePath = path.join(DATA_DIR, path.basename(meta.filename));
      let stat;
      try {
        stat = await fs.stat(filePath);
      } catch {
        if (req.method === 'HEAD') {
          res.writeHead(404);
          res.end();
        } else {
          sendJson(res, 404, { error: 'Audio file missing' });
        }
        return;
      }
      const total = stat.size;
      const rawMime = meta.mimeType || 'audio/mpeg';
      const mimeType = rawMime === 'audio/x-m4a' ? 'audio/mp4' : rawMime;

      if (req.method === 'HEAD') {
        res.writeHead(200, {
          'Content-Type': mimeType,
          'Content-Length': total,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-cache',
        });
        res.end();
        return;
      }

      const rangeHeader = req.headers.range;
      if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader)) {
        const [startRaw, endRaw] = rangeHeader.replace(/^bytes=/i, '').split('-');
        let start = startRaw ? Number.parseInt(startRaw, 10) : 0;
        let end = endRaw
          ? Number.parseInt(endRaw, 10)
          : Math.min(total - 1, start + AUDIO_CHUNK_BYTES - 1);
        if (Number.isNaN(start)) start = 0;
        if (Number.isNaN(end) || end >= total) end = total - 1;
        if (start > end || start >= total) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}` });
          res.end();
          return;
        }
        const chunkLen = end - start + 1;
        const fh = await fs.open(filePath, 'r');
        try {
          const out = Buffer.allocUnsafe(chunkLen);
          await fh.read(out, 0, chunkLen, start);
          res.writeHead(206, {
            'Content-Type': mimeType,
            'Content-Length': chunkLen,
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-cache',
          });
          res.end(out);
        } finally {
          await fh.close();
        }
        return;
      }
      const buf = await fs.readFile(filePath);
      res.writeHead(200, {
        'Content-Type': mimeType,
        'Content-Length': total,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-cache',
      });
      res.end(buf);
      return;
    }

    if (req.method === 'PUT' && pathname === '/api/audio') {
      const rawType = String(req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (!rawType.startsWith('audio/')) {
        sendJson(res, 400, { error: 'Unsupported audio Content-Type' });
        return;
      }
      const buf = await readBodyBuffer(req, MAX_AUDIO_BYTES);
      if (buf.length === 0 || buf.length > MAX_AUDIO_BYTES) {
        sendJson(res, 400, { error: 'Audio size out of range' });
        return;
      }
      const ext = AUDIO_EXT_BY_MIME[rawType] || 'bin';
      const filename = `custom-audio.${ext}`;
      const rawNameHeader = req.headers['x-audio-filename'];
      let originalName = 'custom-audio';
      if (typeof rawNameHeader === 'string' && rawNameHeader.trim()) {
        try {
          originalName = decodeURIComponent(rawNameHeader).slice(0, 120);
        } catch {
          originalName = rawNameHeader.slice(0, 120);
        }
      }
      await removeExistingAudioFiles();
      const rawPath = path.join(DATA_DIR, filename);
      await fs.writeFile(rawPath, buf);

      let finalFilename = filename;
      let finalMime = rawType === 'audio/x-m4a' ? 'audio/mp4' : rawType;
      let finalSize = buf.length;
      let optimized = false;

      const optFilename = 'custom-audio.m4a';
      const optPath = path.join(DATA_DIR, optFilename);
      const optSize = await optimizeAudioFile(rawPath, optPath);
      if (optSize && optSize > 0) {
        if (rawPath !== optPath) {
          await fs.rm(rawPath, { force: true }).catch(() => {});
        }
        finalFilename = optFilename;
        finalMime = 'audio/mp4';
        finalSize = optSize;
        optimized = true;
      }

      const meta = {
        filename: finalFilename,
        originalName,
        mimeType: finalMime,
        size: finalSize,
        optimized,
        updatedAt: Date.now(),
      };
      await writeJsonAtomic(AUDIO_META_FILE, meta);
      sendJson(res, 200, {
        exists: true,
        originalName: meta.originalName,
        mimeType: meta.mimeType,
        size: meta.size,
        updatedAt: meta.updatedAt,
        url: '/api/audio',
      });
      return;
    }

    if (req.method === 'DELETE' && pathname === '/api/audio') {
      await removeExistingAudioFiles();
      sendJson(res, 200, { ok: true });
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
          thumbUrl: `/api/memories/${encodeURIComponent(item.id)}/thumb`,
        }))
      );
      return;
    }

    const thumbMatch = pathname.match(/^\/api\/memories\/([^/]+)\/thumb$/);
    if ((req.method === 'GET' || req.method === 'HEAD') && thumbMatch) {
      const id = sanitizeId(decodeURIComponent(thumbMatch[1]));
      const items = await readIndex();
      const entry = items.find((i) => i.id === id);
      if (!entry) {
        if (req.method === 'HEAD') {
          res.writeHead(404);
          res.end();
        } else {
          sendJson(res, 404, { error: 'Not found' });
        }
        return;
      }
      const origPath = path.join(DATA_DIR, entry.filename);
      const thumbPath = await ensureThumb(id, origPath);
      const servePath = thumbPath || origPath;
      const ext = path.extname(entry.filename).slice(1).toLowerCase();
      const contentType = thumbPath
        ? 'image/jpeg'
        : entry.mimeType || MIME_BY_EXT[ext] || 'image/png';
      if (req.method === 'HEAD') {
        const stat = await fs.stat(servePath);
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Content-Length': stat.size,
        });
        res.end();
        return;
      }
      const buf = await fs.readFile(servePath);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Content-Length': buf.length,
      });
      res.end(buf);
      return;
    }

    const imageMatch = pathname.match(/^\/api\/memories\/([^/]+)\/image$/);
    if ((req.method === 'GET' || req.method === 'HEAD') && imageMatch) {
      const id = sanitizeId(decodeURIComponent(imageMatch[1]));
      const items = await readIndex();
      const entry = items.find((i) => i.id === id);
      if (!entry) {
        if (req.method === 'HEAD') {
          res.writeHead(404);
          res.end();
        } else {
          sendJson(res, 404, { error: 'Not found' });
        }
        return;
      }
      const filePath = path.join(DATA_DIR, entry.filename);
      const ext = path.extname(entry.filename).slice(1).toLowerCase();
      const contentType = entry.mimeType || MIME_BY_EXT[ext] || 'image/png';
      if (req.method === 'HEAD') {
        const stat = await fs.stat(filePath);
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Content-Length': stat.size,
        });
        res.end();
        return;
      }
      const buf = await fs.readFile(filePath);
      res.writeHead(200, {
        'Content-Type': contentType,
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
      const origPath = path.join(DATA_DIR, filename);
      await fs.writeFile(origPath, imgBuf);
      void ensureThumb(id, origPath);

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
        thumbUrl: `/api/memories/${encodeURIComponent(id)}/thumb`,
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
          await fs.rm(getThumbPath(removed.id), { force: true });
        }
        sendJson(res, 200, { ok: true });
        return;
      }
    }

    if (req.method === 'DELETE' && pathname === '/api/memories') {
      const items = await readIndex();
      for (const item of items) {
        await fs.rm(path.join(DATA_DIR, item.filename), { force: true });
        await fs.rm(getThumbPath(item.id), { force: true });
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
  void optimizeExistingAudioOnBoot();
});
