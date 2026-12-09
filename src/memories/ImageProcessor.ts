import type { MemoryItem } from '../app/types.ts';

export const MAX_MEMORIES = 25;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_LONG_EDGE_PX = 1600;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function validateImageFile(file: Pick<File, 'type' | 'size' | 'name'>): {
  ok: boolean;
  reason?: 'type' | 'size';
} {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return { ok: false, reason: 'type' };
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
    return { ok: false, reason: 'size' };
  }
  return { ok: true };
}

export async function processImageFile(file: File): Promise<MemoryItem> {
  const check = validateImageFile(file);
  if (!check.ok) {
    throw new Error(`Invalid image file (${check.reason})`);
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width <= 0 || height <= 0) {
      throw new Error('Empty image dimensions');
    }

    const scale = Math.min(1, MAX_LONG_EDGE_PX / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const outType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Canvas encoding failed'))),
        outType,
        0.9
      );
    });

    const now = Date.now();
    const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Winter Memory';
    return {
      id: `mem_${now}_${Math.random().toString(36).slice(2, 8)}`,
      blob,
      title: baseName,
      note: '',
      date: new Date().toISOString().slice(0, 10),
      createdAt: now,
      updatedAt: now,
      isPlaceholder: false,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image decode failed'));
    img.src = src;
  });
}
