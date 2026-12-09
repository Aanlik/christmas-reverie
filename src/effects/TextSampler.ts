export interface SampledPoint {
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
}

export function sampleTextPoints(
  text: string,
  maxPoints: number,
  paletteHex: string[]
): SampledPoint[] {
  const cleanText = (text || '星愿奇境').trim().slice(0, 80) || '星愿奇境';
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 240;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  const fontSize = cleanText.length > 18 ? 42 : cleanText.length > 10 ? 58 : 76;
  ctx.font = `700 ${fontSize}px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Wrap into 2 lines if long
  if (cleanText.length > 14) {
    const mid = Math.ceil(cleanText.length / 2);
    ctx.fillText(cleanText.slice(0, mid), 450, 82, 840);
    ctx.fillText(cleanText.slice(mid), 450, 162, 840);
  } else {
    ctx.fillText(cleanText, 450, 120, 840);
  }

  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const candidates: SampledPoint[] = [];
  const step = 3;

  for (let y = 0; y < canvas.height; y += step) {
    for (let x = 0; x < canvas.width; x += step) {
      const alpha = data[(y * canvas.width + x) * 4 + 3];
      if (alpha > 85) {
        const hex = paletteHex[(candidates.length + x) % paletteHex.length];
        const rgb = hexToRgb(hex);
        candidates.push({
          x: ((x - canvas.width / 2) / canvas.width) * 18.5,
          y: ((canvas.height / 2 - y) / canvas.height) * 5.6 + 2.8,
          r: rgb.r,
          g: rgb.g,
          b: rgb.b,
        });
      }
    }
  }

  return downsamplePoints(candidates, maxPoints);
}

export async function samplePhotoPoints(
  blob: Blob,
  maxPoints: number
): Promise<SampledPoint[]> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Photo decode failed'));
      i.src = url;
    });

    const aspect = (img.naturalWidth || 1) / (img.naturalHeight || 1);
    const budget = Math.max(576, maxPoints);
    const rows = Math.max(24, Math.floor(Math.sqrt(budget / Math.max(aspect, 0.25))));
    const cols = Math.max(
      24,
      Math.min(Math.floor(budget / rows), Math.round(rows * aspect))
    );

    const canvas = document.createElement('canvas');
    canvas.width = cols;
    canvas.height = rows;
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, cols, rows);

    const maxSpan = 12.2;
    const worldW = aspect >= 1 ? maxSpan : maxSpan * aspect;
    const worldH = aspect >= 1 ? maxSpan / aspect : maxSpan;

    const data = ctx.getImageData(0, 0, cols, rows).data;
    const pts: SampledPoint[] = [];

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const idx = (y * cols + x) * 4;
        const a = data[idx + 3];
        if (a < 40) continue;
        // Convert sRGB bytes to linear light so EffectComposer ACESFilmicToneMapping + OutputPass keep true portrait contrast
        pts.push({
          x: ((x + 0.5) / cols - 0.5) * worldW,
          y: (0.5 - (y + 0.5) / rows) * worldH + 1.6,
          r: Math.pow(data[idx] / 255, 2.2),
          g: Math.pow(data[idx + 1] / 255, 2.2),
          b: Math.pow(data[idx + 2] / 255, 2.2),
        });
      }
    }
    return pts;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function downsamplePoints(points: SampledPoint[], maxPoints: number): SampledPoint[] {
  if (points.length <= maxPoints) return points;
  const result: SampledPoint[] = [];
  const stride = points.length / maxPoints;
  for (let i = 0; i < maxPoints; i++) {
    result.push(points[Math.floor(i * stride)]);
  }
  return result;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}
