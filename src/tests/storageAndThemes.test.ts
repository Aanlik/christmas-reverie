import { describe, it, expect, vi } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_SETTINGS,
  MemoryDB,
  migrateSettings,
} from '../storage/MemoryDB.ts';
import { ServerPhotoStore } from '../storage/ServerPhotoStore.ts';
import { validateImageFile } from '../memories/ImageProcessor.ts';
import { THEMES, THEME_ORDER, getNextThemeId } from '../themes/themes.ts';

describe('Storage, Image Validation & Themes', () => {
  it('migrates partial/legacy settings safely with clamped limits', () => {
    const migrated = migrateSettings({
      schemaVersion: 0,
      theme: 'emerald-aurora',
      customTitle: '我们的冬日奇境',
      greeting: 'x'.repeat(150),
      volume: 3.5,
      locale: 'en',
      giftLetters: ['A', 'B', 'C', 'D', 'E'],
      unknownField: 'ignored',
    });
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.theme).toBe('emerald-aurora');
    expect(migrated.customTitle).toBe('我们的冬日奇境');
    expect(migrated.greeting.length).toBe(80);
    expect(migrated.volume).toBe(1);
    expect(migrated.locale).toBe('en');
    expect(migrated.giftLetters).toEqual(['A', 'B', 'C', 'D', 'E']);

    expect(migrateSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('supports session fallback CRUD when IndexedDB is unavailable', async () => {
    const db = new MemoryDB();
    const res = await db.init();
    expect(res.persistent).toBe(false);

    await db.putMemory({
      id: 'm1',
      blob: new Blob(['hello'], { type: 'image/png' }),
      title: 'Test',
      note: 'Winter Note',
      date: '2026-12-25',
      createdAt: 100,
      updatedAt: 100,
    });
    expect((await db.listMemories())).toHaveLength(1);
    await db.deleteMemory('m1');
    expect((await db.listMemories())).toHaveLength(0);
  });

  it('validates JPEG/PNG/WebP types and 20MB size limit', () => {
    expect(validateImageFile({ type: 'image/jpeg', size: 1024, name: 'a.jpg' }).ok).toBe(true);
    expect(validateImageFile({ type: 'image/png', size: 1024, name: 'a.png' }).ok).toBe(true);
    expect(validateImageFile({ type: 'image/webp', size: 1024, name: 'a.webp' }).ok).toBe(true);
    expect(validateImageFile({ type: 'application/pdf', size: 1024, name: 'a.pdf' })).toEqual({
      ok: false,
      reason: 'type',
    });
    expect(
      validateImageFile({ type: 'image/jpeg', size: 21 * 1024 * 1024, name: 'big.jpg' })
    ).toEqual({
      ok: false,
      reason: 'size',
    });
  });

  it('exposes all 6 P0+P1 themes with valid hex palettes', () => {
    expect(THEME_ORDER).toHaveLength(6);
    for (const id of THEME_ORDER) {
      expect(THEMES[id].bgDeep).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(THEMES[id].treeColors).toHaveLength(4);
    }
    expect(getNextThemeId('cosmic-core')).toBe('silver-diamond');
  });

  it('loads server memories in parallel order and skips individual failed images', async () => {
    const records = Array.from({ length: 10 }, (_, idx) => ({
      id: `m${idx}`,
      title: `Photo ${idx}`,
      note: '',
      createdAt: 100 + idx,
      updatedAt: 100 + idx,
      mimeType: 'image/jpeg',
      imageUrl: `/api/memories/m${idx}/image`,
    }));

    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/memories') {
        return new Response(JSON.stringify(records), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/m3/')) {
        throw new Error('simulated network blip');
      }
      if (url.includes('/m7/')) {
        return new Response(null, { status: 404 });
      }
      return new Response(new Blob(['img-bytes'], { type: 'image/jpeg' }), {
        status: 200,
      });
    }) as typeof fetch;

    try {
      const store = new ServerPhotoStore();
      const loaded = await store.listMemories();
      expect(loaded.map((m) => m.id)).toEqual([
        'm0',
        'm1',
        'm2',
        'm4',
        'm5',
        'm6',
        'm8',
        'm9',
      ]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
