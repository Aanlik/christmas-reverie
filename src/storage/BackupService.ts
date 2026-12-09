import type {
  AppSettings,
  ConstellationItem,
  MemoryItem,
  WishItem,
} from '../app/types.ts';
import { MAX_MEMORIES } from '../memories/ImageProcessor.ts';
import { migrateSettings } from './MemoryDB.ts';

export interface SerializedMemory {
  id: string;
  title: string;
  note: string;
  date?: string;
  createdAt: number;
  updatedAt: number;
  dataUrl: string;
}

export interface ReverieBackupBundle {
  format: 'christmas-reverie-backup';
  version: number;
  exportedAt: number;
  settings: AppSettings;
  memories: SerializedMemory[];
  constellations: ConstellationItem[];
  wishes: WishItem[];
}

export interface ParsedBackup {
  settings: AppSettings;
  memories: MemoryItem[];
  constellations: ConstellationItem[];
  wishes: WishItem[];
}

export async function createBackupBundle(
  settings: AppSettings,
  memories: MemoryItem[],
  constellations: ConstellationItem[],
  wishes: WishItem[]
): Promise<ReverieBackupBundle> {
  const serializedMemories: SerializedMemory[] = [];
  for (const m of memories) {
    if (m.isPlaceholder) continue;
    const dataUrl = await blobToDataUrl(m.blob);
    serializedMemories.push({
      id: m.id,
      title: m.title,
      note: m.note,
      date: m.date,
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
      dataUrl,
    });
  }

  return {
    format: 'christmas-reverie-backup',
    version: 1,
    exportedAt: Date.now(),
    settings: migrateSettings(settings),
    memories: serializedMemories,
    constellations,
    wishes,
  };
}

export function validateAndParseBackup(rawJson: string): ParsedBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Backup file is not valid JSON');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup root must be an object');
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.format !== 'christmas-reverie-backup' || obj.version !== 1) {
    throw new Error('Unsupported backup format or version');
  }

  if (
    !Array.isArray(obj.memories) ||
    !Array.isArray(obj.constellations) ||
    !Array.isArray(obj.wishes)
  ) {
    throw new Error('Malformed backup arrays');
  }

  const settings = migrateSettings(obj.settings);
  const memories: MemoryItem[] = [];

  for (const rawMem of obj.memories.slice(0, MAX_MEMORIES)) {
    if (!rawMem || typeof rawMem !== 'object') {
      throw new Error('Invalid memory record');
    }
    const m = rawMem as Record<string, unknown>;
    if (
      typeof m.id !== 'string' ||
      typeof m.title !== 'string' ||
      typeof m.note !== 'string' ||
      typeof m.dataUrl !== 'string'
    ) {
      throw new Error('Memory entry missing required fields');
    }
    if (!/^data:image\/(png|jpeg|webp);base64,/i.test(m.dataUrl)) {
      throw new Error('Invalid image data URL in backup');
    }
    const blob = dataUrlToBlob(m.dataUrl);
    memories.push({
      id: m.id.slice(0, 64),
      title: m.title.slice(0, 80),
      note: m.note.slice(0, 1000),
      date: typeof m.date === 'string' ? m.date.slice(0, 32) : undefined,
      createdAt:
        typeof m.createdAt === 'number' && Number.isFinite(m.createdAt)
          ? m.createdAt
          : Date.now(),
      updatedAt:
        typeof m.updatedAt === 'number' && Number.isFinite(m.updatedAt)
          ? m.updatedAt
          : Date.now(),
      blob,
      isPlaceholder: false,
    });
  }

  const constellations: ConstellationItem[] = [];
  for (const rawC of obj.constellations.slice(0, 12)) {
    if (!rawC || typeof rawC !== 'object') throw new Error('Invalid constellation');
    const c = rawC as Record<string, unknown>;
    if (
      typeof c.id !== 'string' ||
      typeof c.color !== 'string' ||
      !Array.isArray(c.points)
    ) {
      throw new Error('Malformed constellation record');
    }
    const validPts = c.points
      .slice(0, 120)
      .filter(
        (p): p is [number, number, number] =>
          Array.isArray(p) &&
          p.length === 3 &&
          p.every((n) => typeof n === 'number' && Number.isFinite(n))
      );
    if (validPts.length >= 3) {
      constellations.push({
        id: c.id.slice(0, 64),
        points: validPts,
        color: /^#[0-9A-Fa-f]{6}$/.test(c.color) ? c.color : '#F5FCFF',
        createdAt:
          typeof c.createdAt === 'number' ? c.createdAt : Date.now(),
      });
    }
  }

  const wishes: WishItem[] = [];
  for (const rawW of obj.wishes.slice(0, 50)) {
    if (!rawW || typeof rawW !== 'object') throw new Error('Invalid wish');
    const w = rawW as Record<string, unknown>;
    if (typeof w.id !== 'string' || typeof w.text !== 'string') {
      throw new Error('Malformed wish record');
    }
    wishes.push({
      id: w.id.slice(0, 64),
      text: w.text.slice(0, 120),
      createdAt: typeof w.createdAt === 'number' ? w.createdAt : Date.now(),
    });
  }

  return { settings, memories, constellations, wishes };
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function capturePosterBlob(
  webglCanvas: HTMLCanvasElement,
  title: string,
  greeting: string,
  accentColor: string
): Promise<Blob> {
  const w = webglCanvas.width || 1280;
  const h = webglCanvas.height || 720;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  if (!ctx) return Promise.reject(new Error('2D canvas unavailable'));

  ctx.drawImage(webglCanvas, 0, 0, w, h);

  // Subtle decorative border & localized title/greeting stamp
  ctx.strokeStyle = accentColor;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = Math.max(2, Math.round(w * 0.002));
  const pad = Math.round(w * 0.024);
  ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

  ctx.globalAlpha = 0.92;
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 12;
  ctx.font = `600 ${Math.round(h * 0.042)}px "PingFang SC", system-ui, sans-serif`;
  ctx.fillText(title, w / 2, pad + Math.round(h * 0.06));

  ctx.font = `400 ${Math.round(h * 0.024)}px "PingFang SC", system-ui, sans-serif`;
  ctx.fillStyle = accentColor;
  ctx.fillText(greeting, w / 2, h - pad - Math.round(h * 0.03));

  return new Promise((resolve, reject) => {
    out.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Poster export failed'))),
      'image/png'
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to serialize blob'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0].match(/data:([^;]+);base64/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const binary = atob(parts[1] || '');
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}
