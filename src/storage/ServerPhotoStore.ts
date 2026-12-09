import type {
  AppSettings,
  ConstellationItem,
  MemoryItem,
  WishItem,
} from '../app/types.ts';

export interface ServerAudioMeta {
  exists: boolean;
  originalName?: string;
  mimeType?: string;
  size?: number;
  updatedAt?: number;
  url?: string;
}

interface ServerMemoryRecord {
  id: string;
  title: string;
  note: string;
  date?: string;
  createdAt: number;
  updatedAt: number;
  mimeType: string;
  imageUrl: string;
  thumbUrl?: string;
}

const HEALTH_TIMEOUT_MS = 8000;
const SETTINGS_TIMEOUT_MS = 10000;
const MEMORY_LIST_TIMEOUT_MS = 15000;
const IMAGE_FETCH_TIMEOUT_MS = 30000;
const IMAGE_FETCH_CONCURRENCY = 16;

async function fetchWithTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs = IMAGE_FETCH_TIMEOUT_MS
): Promise<Response> {
  if (typeof AbortController === 'undefined') {
    return fetch(input, init);
  }
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export class ServerPhotoStore {
  private available = false;

  async checkAvailability(): Promise<boolean> {
    if (typeof fetch === 'undefined') {
      this.available = false;
      return false;
    }
    try {
      const res = await fetchWithTimeout(
        '/api/health',
        { cache: 'no-store' },
        HEALTH_TIMEOUT_MS
      );
      this.available = res.ok;
    } catch {
      this.available = false;
    }
    return this.available;
  }

  isAvailable(): boolean {
    return this.available;
  }

  async loadSettings(): Promise<Partial<AppSettings> | null> {
    try {
      const res = await fetchWithTimeout(
        '/api/settings',
        { cache: 'no-store' },
        SETTINGS_TIMEOUT_MS
      );
      if (!res.ok) return null;
      this.available = true;
      const data = (await res.json()) as Partial<AppSettings>;
      if (!data || typeof data !== 'object' || Object.keys(data).length === 0) {
        return null;
      }
      return data;
    } catch {
      return null;
    }
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    });
    if (!res.ok) {
      throw new Error(`Server settings save failed (${res.status})`);
    }
  }

  async listMemories(onBatch?: (items: MemoryItem[]) => void): Promise<MemoryItem[]> {
    const res = await fetchWithTimeout(
      '/api/memories',
      { cache: 'no-store' },
      MEMORY_LIST_TIMEOUT_MS
    );
    if (!res.ok) throw new Error('Failed to list server memories');
    this.available = true;
    const records = (await res.json()) as ServerMemoryRecord[];
    if (records.length === 0) return [];

    const results: Array<MemoryItem | null> = new Array(records.length).fill(null);
    let nextIdx = 0;
    let loadedCount = 0;
    const workerCount = Math.min(IMAGE_FETCH_CONCURRENCY, records.length);

    const fetchImageOnce = async (rec: ServerMemoryRecord): Promise<MemoryItem | null> => {
      const targetUrl = rec.thumbUrl || rec.imageUrl;
      const imgRes = await fetchWithTimeout(
        targetUrl,
        {},
        IMAGE_FETCH_TIMEOUT_MS
      );
      if (!imgRes.ok) return null;
      const blob = await imgRes.blob();
      return {
        id: rec.id,
        blob,
        title: rec.title,
        note: rec.note,
        date: rec.date,
        createdAt: rec.createdAt,
        updatedAt: rec.updatedAt,
        isPlaceholder: false,
        fullImageUrl: rec.thumbUrl ? rec.imageUrl : undefined,
        fullLoaded: !rec.thumbUrl,
      };
    };

    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (nextIdx < records.length) {
          const i = nextIdx++;
          const rec = records[i];
          let item: MemoryItem | null = null;
          for (let attempt = 0; attempt < 2 && !item; attempt++) {
            try {
              item = await fetchImageOnce(rec);
            } catch {
              // Retry once on transient network/timeout error
            }
          }
          if (item) {
            results[i] = item;
            loadedCount++;
            if (
              onBatch &&
              loadedCount < records.length &&
              (loadedCount === 3 || (loadedCount > 3 && (loadedCount - 3) % 6 === 0))
            ) {
              onBatch(results.filter((x): x is MemoryItem => x !== null));
            }
          }
        }
      })
    );

    return results.filter((item): item is MemoryItem => item !== null);
  }

  async fetchFullImage(url: string): Promise<Blob> {
    const res = await fetchWithTimeout(url, {}, IMAGE_FETCH_TIMEOUT_MS);
    if (!res.ok) {
      throw new Error(`Full image fetch failed (${res.status})`);
    }
    return await res.blob();
  }

  async saveMemory(
    item: MemoryItem,
    onProgress?: (ratio: number) => void
  ): Promise<void> {
    const dataUrl = await blobToDataUrl(item.blob);
    const body = JSON.stringify({
      id: item.id,
      title: item.title,
      note: item.note,
      date: item.date,
      createdAt: item.createdAt,
      dataUrl,
    });

    if (typeof XMLHttpRequest !== 'undefined') {
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/memories');
        xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            onProgress?.(Math.min(0.98, ev.loaded / ev.total));
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            onProgress?.(1);
            resolve();
          } else {
            reject(new Error(`Server save failed (${xhr.status})`));
          }
        };
        xhr.onerror = () => reject(new Error('Network error during upload'));
        xhr.send(body);
      });
      return;
    }

    const res = await fetch('/api/memories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });
    if (!res.ok) {
      throw new Error(`Server save failed (${res.status})`);
    }
    onProgress?.(1);
  }

  async updateNote(
    id: string,
    title: string,
    date: string,
    note: string
  ): Promise<void> {
    const res = await fetch(`/api/memories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, date, note }),
    });
    if (!res.ok) {
      throw new Error(`Server note update failed (${res.status})`);
    }
  }

  async deleteMemory(id: string): Promise<void> {
    const res = await fetch(`/api/memories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      throw new Error(`Server delete failed (${res.status})`);
    }
  }

  async clearAll(): Promise<void> {
    const res = await fetch('/api/memories', { method: 'DELETE' });
    if (!res.ok) {
      throw new Error(`Server clear failed (${res.status})`);
    }
  }

  async listWishes(): Promise<WishItem[]> {
    const res = await fetchWithTimeout(
      '/api/wishes',
      { cache: 'no-store' },
      SETTINGS_TIMEOUT_MS
    );
    if (!res.ok) throw new Error(`Server wishes load failed (${res.status})`);
    const data = (await res.json()) as unknown;
    return Array.isArray(data) ? (data as WishItem[]) : [];
  }

  async saveWishes(wishes: WishItem[]): Promise<void> {
    const res = await fetchWithTimeout(
      '/api/wishes',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(wishes),
      },
      SETTINGS_TIMEOUT_MS
    );
    if (!res.ok) throw new Error(`Server wishes save failed (${res.status})`);
  }

  async listConstellations(): Promise<ConstellationItem[]> {
    const res = await fetchWithTimeout(
      '/api/constellations',
      { cache: 'no-store' },
      SETTINGS_TIMEOUT_MS
    );
    if (!res.ok) {
      throw new Error(`Server constellations load failed (${res.status})`);
    }
    const data = (await res.json()) as unknown;
    return Array.isArray(data) ? (data as ConstellationItem[]) : [];
  }

  async saveConstellations(constellations: ConstellationItem[]): Promise<void> {
    const res = await fetchWithTimeout(
      '/api/constellations',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(constellations),
      },
      SETTINGS_TIMEOUT_MS
    );
    if (!res.ok) {
      throw new Error(`Server constellations save failed (${res.status})`);
    }
  }

  async getAudioMeta(): Promise<ServerAudioMeta> {
    try {
      const res = await fetchWithTimeout(
        '/api/audio/meta',
        { cache: 'no-store' },
        SETTINGS_TIMEOUT_MS
      );
      if (!res.ok) return { exists: false };
      this.available = true;
      return (await res.json()) as ServerAudioMeta;
    } catch {
      return { exists: false };
    }
  }

  async uploadAudio(
    file: File,
    onProgress?: (ratio: number) => void
  ): Promise<ServerAudioMeta> {
    const contentType =
      file.type && file.type.startsWith('audio/') ? file.type : 'audio/mpeg';
    const encodedName = encodeURIComponent(file.name || 'custom-audio');

    if (typeof XMLHttpRequest !== 'undefined') {
      return await new Promise<ServerAudioMeta>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', '/api/audio');
        xhr.setRequestHeader('Content-Type', contentType);
        xhr.setRequestHeader('X-Audio-Filename', encodedName);
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            onProgress?.(Math.min(0.98, ev.loaded / ev.total));
          }
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            onProgress?.(1);
            try {
              resolve(JSON.parse(xhr.responseText || '{}') as ServerAudioMeta);
            } catch {
              resolve({ exists: true, url: '/api/audio' });
            }
          } else {
            reject(new Error(`Server audio upload failed (${xhr.status})`));
          }
        };
        xhr.onerror = () =>
          reject(new Error('Network error during audio upload'));
        xhr.send(file);
      });
    }

    const res = await fetchWithTimeout(
      '/api/audio',
      {
        method: 'PUT',
        headers: {
          'Content-Type': contentType,
          'X-Audio-Filename': encodedName,
        },
        body: file,
      },
      30000
    );
    if (!res.ok) {
      throw new Error(`Server audio upload failed (${res.status})`);
    }
    onProgress?.(1);
    return (await res.json()) as ServerAudioMeta;
  }

  async deleteAudio(): Promise<void> {
    const res = await fetchWithTimeout('/api/audio', { method: 'DELETE' }, SETTINGS_TIMEOUT_MS);
    if (!res.ok) {
      throw new Error(`Server audio delete failed (${res.status})`);
    }
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}
