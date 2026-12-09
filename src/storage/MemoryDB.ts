import type {
  AppSettings,
  ConstellationItem,
  MemoryItem,
  WishItem,
} from '../app/types.ts';

const DB_NAME = 'christmas_reverie_db';
const DB_VERSION = 2;
const STORE_MEMORIES = 'memories';
const STORE_SETTINGS = 'settings';
const STORE_CONSTELLATIONS = 'constellations';
const STORE_WISHES = 'wishes';
const SETTINGS_KEY = 'user_settings';

export const CURRENT_SCHEMA_VERSION = 2;

export const DEFAULT_GIFT_LETTERS = [
  '愿你在新的一年里，眼中有星光，心中有温柔。',
  '星海璀璨，不及此刻与你共度的冬夜温暖。',
  '愿每一份藏在记忆里的微光，都在来年如约绽放。',
];

export const DEFAULT_SETTINGS: AppSettings = {
  schemaVersion: CURRENT_SCHEMA_VERSION,
  theme: 'silver-diamond',
  quality: 'auto',
  customTitle: '',
  greeting: '星愿奇境 · 愿冬日温柔常伴你左右',
  volume: 0.72,
  muted: false,
  snow: true,
  reducedMotion: false,
  autoHideHud: false,
  locale: 'zh-CN',
  holidayMode: 'christmas',
  twoHandZoomEnabled: true,
  twoHandGlobeEnabled: true,
  twoHandHeartEnabled: true,
  swipeMeteorEnabled: true,
  swipeThemeEnabled: true,
  randomFireworksEnabled: false,
  autoOpenMemoryEnabled: false,
  autoOpenMemoryIntervalSec: 12,
  useCustomAudio: true,
  giftLetters: [...DEFAULT_GIFT_LETTERS],
};

export function migrateSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS, giftLetters: [...DEFAULT_GIFT_LETTERS] };
  }
  const obj = raw as Record<string, unknown>;
  const theme =
    obj.theme === 'silver-diamond' ||
    obj.theme === 'champagne-gold' ||
    obj.theme === 'rose-wish' ||
    obj.theme === 'emerald-aurora' ||
    obj.theme === 'cyber-era' ||
    obj.theme === 'cosmic-core'
      ? obj.theme
      : DEFAULT_SETTINGS.theme;
  const quality =
    obj.quality === 'auto' ||
    obj.quality === 'low' ||
    obj.quality === 'medium' ||
    obj.quality === 'high'
      ? obj.quality
      : DEFAULT_SETTINGS.quality;
  const locale =
    obj.locale === 'en' || obj.locale === 'zh-CN' ? obj.locale : 'zh-CN';
  const holidayMode =
    obj.holidayMode === 'newyear' || obj.holidayMode === 'christmas'
      ? obj.holidayMode
      : 'christmas';
  const customTitle =
    typeof obj.customTitle === 'string' ? obj.customTitle.slice(0, 40) : '';
  const greeting =
    typeof obj.greeting === 'string'
      ? obj.greeting.slice(0, 80)
      : DEFAULT_SETTINGS.greeting;
  const volume =
    typeof obj.volume === 'number' && Number.isFinite(obj.volume)
      ? Math.min(1, Math.max(0, obj.volume))
      : DEFAULT_SETTINGS.volume;
  const giftLetters = Array.isArray(obj.giftLetters)
    ? obj.giftLetters
        .slice(0, 12)
        .map((s) => (typeof s === 'string' ? s.slice(0, 400) : ''))
    : [...DEFAULT_GIFT_LETTERS];

  const autoOpenMemoryIntervalSec =
    typeof obj.autoOpenMemoryIntervalSec === 'number' &&
    Number.isFinite(obj.autoOpenMemoryIntervalSec)
      ? Math.round(Math.min(120, Math.max(5, obj.autoOpenMemoryIntervalSec)))
      : DEFAULT_SETTINGS.autoOpenMemoryIntervalSec;

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    theme,
    quality,
    customTitle,
    greeting,
    volume,
    muted: typeof obj.muted === 'boolean' ? obj.muted : false,
    snow: typeof obj.snow === 'boolean' ? obj.snow : true,
    reducedMotion:
      typeof obj.reducedMotion === 'boolean' ? obj.reducedMotion : false,
    autoHideHud:
      typeof obj.autoHideHud === 'boolean' ? obj.autoHideHud : false,
    locale,
    holidayMode,
    twoHandZoomEnabled:
      typeof obj.twoHandZoomEnabled === 'boolean' ? obj.twoHandZoomEnabled : true,
    twoHandGlobeEnabled:
      typeof obj.twoHandGlobeEnabled === 'boolean'
        ? obj.twoHandGlobeEnabled
        : true,
    twoHandHeartEnabled:
      typeof obj.twoHandHeartEnabled === 'boolean'
        ? obj.twoHandHeartEnabled
        : true,
    swipeMeteorEnabled:
      typeof obj.swipeMeteorEnabled === 'boolean' ? obj.swipeMeteorEnabled : true,
    swipeThemeEnabled:
      typeof obj.swipeThemeEnabled === 'boolean' ? obj.swipeThemeEnabled : true,
    randomFireworksEnabled:
      typeof obj.randomFireworksEnabled === 'boolean'
        ? obj.randomFireworksEnabled
        : false,
    autoOpenMemoryEnabled:
      typeof obj.autoOpenMemoryEnabled === 'boolean'
        ? obj.autoOpenMemoryEnabled
        : false,
    autoOpenMemoryIntervalSec,
    useCustomAudio:
      typeof obj.useCustomAudio === 'boolean' ? obj.useCustomAudio : true,
    giftLetters,
  };
}

export class QuotaExceededStorageError extends Error {
  constructor() {
    super('Browser storage quota exceeded');
    this.name = 'QuotaExceededStorageError';
  }
}

export class MemoryDB {
  private db: IDBDatabase | null = null;
  private sessionFallback = false;
  private sessionMemories: MemoryItem[] = [];
  private sessionConstellations: ConstellationItem[] = [];
  private sessionWishes: WishItem[] = [];
  private sessionSettings: AppSettings = migrateSettings(null);

  async init(): Promise<{ persistent: boolean }> {
    if (typeof indexedDB === 'undefined') {
      this.sessionFallback = true;
      return { persistent: false };
    }
    try {
      this.db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_MEMORIES)) {
            db.createObjectStore(STORE_MEMORIES, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
            db.createObjectStore(STORE_SETTINGS);
          }
          if (!db.objectStoreNames.contains(STORE_CONSTELLATIONS)) {
            db.createObjectStore(STORE_CONSTELLATIONS, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(STORE_WISHES)) {
            db.createObjectStore(STORE_WISHES, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return { persistent: true };
    } catch {
      this.sessionFallback = true;
      return { persistent: false };
    }
  }

  isPersistent(): boolean {
    return !this.sessionFallback && this.db !== null;
  }

  async loadSettings(): Promise<AppSettings> {
    if (this.sessionFallback || !this.db) {
      return migrateSettings(this.sessionSettings);
    }
    return new Promise((resolve) => {
      const tx = this.db!.transaction(STORE_SETTINGS, 'readonly');
      const req = tx.objectStore(STORE_SETTINGS).get(SETTINGS_KEY);
      req.onsuccess = () => resolve(migrateSettings(req.result));
      req.onerror = () => resolve(migrateSettings(null));
    });
  }

  async saveSettings(settings: AppSettings): Promise<void> {
    const clean = migrateSettings(settings);
    this.sessionSettings = clean;
    if (this.sessionFallback || !this.db) return;

    await new Promise<void>((resolve, reject) => {
      const tx = this.db!.transaction(STORE_SETTINGS, 'readwrite');
      const req = tx.objectStore(STORE_SETTINGS).put(clean, SETTINGS_KEY);
      req.onerror = () => reject(this.mapError(req.error));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(this.mapError(tx.error));
      tx.onabort = () => reject(this.mapError(tx.error));
    });
  }

  async listMemories(): Promise<MemoryItem[]> {
    if (this.sessionFallback || !this.db) {
      return [...this.sessionMemories].sort((a, b) => a.createdAt - b.createdAt);
    }
    return this.getAllFromStore<MemoryItem>(STORE_MEMORIES);
  }

  async putMemory(item: MemoryItem): Promise<void> {
    const sanitized: MemoryItem = {
      ...item,
      title: item.title.slice(0, 80),
      note: item.note.slice(0, 1000),
      date: item.date?.slice(0, 32),
    };

    if (this.sessionFallback || !this.db) {
      const idx = this.sessionMemories.findIndex((m) => m.id === sanitized.id);
      if (idx >= 0) this.sessionMemories[idx] = sanitized;
      else this.sessionMemories.push(sanitized);
      return;
    }

    await this.putInStore(STORE_MEMORIES, sanitized);
  }

  async deleteMemory(id: string): Promise<void> {
    if (this.sessionFallback || !this.db) {
      this.sessionMemories = this.sessionMemories.filter((m) => m.id !== id);
      return;
    }
    await this.deleteFromStore(STORE_MEMORIES, id);
  }

  async listConstellations(): Promise<ConstellationItem[]> {
    if (this.sessionFallback || !this.db) {
      return [...this.sessionConstellations].sort(
        (a, b) => a.createdAt - b.createdAt
      );
    }
    return this.getAllFromStore<ConstellationItem>(STORE_CONSTELLATIONS);
  }

  async putConstellation(item: ConstellationItem): Promise<void> {
    if (this.sessionFallback || !this.db) {
      this.sessionConstellations.push(item);
      return;
    }
    await this.putInStore(STORE_CONSTELLATIONS, item);
  }

  async deleteConstellation(id: string): Promise<void> {
    if (this.sessionFallback || !this.db) {
      this.sessionConstellations = this.sessionConstellations.filter(
        (c) => c.id !== id
      );
      return;
    }
    await this.deleteFromStore(STORE_CONSTELLATIONS, id);
  }

  async listWishes(): Promise<WishItem[]> {
    if (this.sessionFallback || !this.db) {
      return [...this.sessionWishes].sort((a, b) => a.createdAt - b.createdAt);
    }
    return this.getAllFromStore<WishItem>(STORE_WISHES);
  }

  async putWish(item: WishItem): Promise<void> {
    const clean: WishItem = {
      ...item,
      text: item.text.slice(0, 120),
    };
    if (this.sessionFallback || !this.db) {
      this.sessionWishes.push(clean);
      return;
    }
    await this.putInStore(STORE_WISHES, clean);
  }

  async deleteWish(id: string): Promise<void> {
    if (this.sessionFallback || !this.db) {
      this.sessionWishes = this.sessionWishes.filter((w) => w.id !== id);
      return;
    }
    await this.deleteFromStore(STORE_WISHES, id);
  }

  async clearAll(): Promise<void> {
    this.sessionMemories = [];
    this.sessionConstellations = [];
    this.sessionWishes = [];
    this.sessionSettings = migrateSettings(null);
    if (this.sessionFallback || !this.db) return;

    await new Promise<void>((resolve, reject) => {
      const tx = this.db!.transaction(
        [STORE_MEMORIES, STORE_SETTINGS, STORE_CONSTELLATIONS, STORE_WISHES],
        'readwrite'
      );
      tx.objectStore(STORE_MEMORIES).clear();
      tx.objectStore(STORE_SETTINGS).clear();
      tx.objectStore(STORE_CONSTELLATIONS).clear();
      tx.objectStore(STORE_WISHES).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  private async getAllFromStore<T extends { createdAt: number }>(
    storeName: string
  ): Promise<T[]> {
    return new Promise((resolve, reject) => {
      const tx = this.db!.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => {
        const list = (req.result as T[]) || [];
        resolve(list.sort((a, b) => a.createdAt - b.createdAt));
      };
      req.onerror = () => reject(req.error);
    });
  }

  private async putInStore(storeName: string, value: unknown): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const tx = this.db!.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).put(value);
      req.onerror = () => reject(this.mapError(req.error));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(this.mapError(tx.error));
      tx.onabort = () => reject(this.mapError(tx.error));
    });
  }

  private async deleteFromStore(storeName: string, id: string): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const tx = this.db!.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  private mapError(err: DOMException | null): Error {
    if (err && err.name === 'QuotaExceededError') {
      return new QuotaExceededStorageError();
    }
    return err ?? new Error('IndexedDB write failed');
  }

  dispose(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }
}
