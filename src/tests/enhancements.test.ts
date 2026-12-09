import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { DEFAULT_SETTINGS, migrateSettings } from '../storage/MemoryDB.ts';
import { ServerPhotoStore } from '../storage/ServerPhotoStore.ts';
import { CrystalGlobeLayer } from '../scenes/CrystalGlobeLayer.ts';
import { MemoryCardModal } from '../memories/MemoryCardModal.ts';
import { THEMES } from '../themes/themes.ts';
import type { MemoryItem } from '../app/types.ts';

describe('Enhancements: Settings, Crystal Globe Scale, Card Auto-Flip, Server Sync', () => {
  it('migrates and clamps new atmosphere & audio settings safely', () => {
    expect(DEFAULT_SETTINGS.randomFireworksEnabled).toBe(false);
    expect(DEFAULT_SETTINGS.autoOpenMemoryEnabled).toBe(false);
    expect(DEFAULT_SETTINGS.autoOpenMemoryIntervalSec).toBe(12);
    expect(DEFAULT_SETTINGS.useCustomAudio).toBe(true);

    const lowClamp = migrateSettings({
      randomFireworksEnabled: true,
      autoOpenMemoryEnabled: true,
      autoOpenMemoryIntervalSec: 1.2,
      useCustomAudio: false,
    });
    expect(lowClamp.randomFireworksEnabled).toBe(true);
    expect(lowClamp.autoOpenMemoryEnabled).toBe(true);
    expect(lowClamp.autoOpenMemoryIntervalSec).toBe(5);
    expect(lowClamp.useCustomAudio).toBe(false);

    const highClamp = migrateSettings({
      autoOpenMemoryIntervalSec: 999,
    });
    expect(highClamp.autoOpenMemoryIntervalSec).toBe(120);
  });

  it('scales CrystalGlobeLayer contents cleanly for Tree, Nebula, and Scatter inside radius 7.2', () => {
    const scene = new THREE.Scene();
    const globe = new CrystalGlobeLayer(scene, 'low', THEMES['silver-diamond']);

    // Inactive -> scale 1.0
    expect(globe.getSceneContentScale(0, 0)).toBeCloseTo(1.0, 5);
    expect(globe.getSceneContentScale(1, 0)).toBeCloseTo(1.0, 5);

    globe.setActive(true);
    // Advance blend smoothly to ~1.0
    for (let i = 0; i < 60; i++) {
      globe.update(0.1, i * 0.1, true);
    }

    const treeScale = globe.getSceneContentScale(0, 0);
    const nebulaScale = globe.getSceneContentScale(1, 0);
    const scatterScale = globe.getSceneContentScale(0, 1);

    expect(treeScale).toBeCloseTo(0.68, 2);
    expect(nebulaScale).toBeCloseTo(0.46, 2);
    expect(scatterScale).toBeCloseTo(0.26, 2);

    // Nebula max radius ~13 * nebulaScale < 7.2; Scatter max radius ~25 * scatterScale < 7.2
    expect(13 * nebulaScale).toBeLessThan(7.2);
    expect(25 * scatterScale).toBeLessThan(7.2);

    globe.dispose();
  });

  describe('MemoryCardModal auto-flip sequence', () => {
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;

    beforeEach(() => {
      vi.useFakeTimers();
      URL.createObjectURL = vi.fn(() => 'blob:mock-url');
      URL.revokeObjectURL = vi.fn();
    });

    afterEach(() => {
      vi.useRealTimers();
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
    });

    const sampleItem: MemoryItem = {
      id: 'mem_1',
      blob: new Blob(['img'], { type: 'image/jpeg' }),
      title: 'Winter Night',
      note: 'Warm starlight note',
      date: '2026-12-25',
      createdAt: 100,
      updatedAt: 100,
    };

    it('flips from front -> back -> front and notifies onAutoFlipComplete', () => {
      const container = document.createElement('div');
      const onAutoFlipComplete = vi.fn();
      const modal = new MemoryCardModal(container, {
        onPrev: vi.fn(),
        onNext: vi.fn(),
        onClose: vi.fn(),
        onSaveNote: vi.fn(),
        onDelete: vi.fn(),
        onAutoFlipComplete,
      });

      modal.show(sampleItem, { autoFlip: true, reducedMotion: true });
      expect(modal.isOpen()).toBe(true);
      expect(modal.isFlipped()).toBe(false);

      // After 3s -> flips to back note
      vi.advanceTimersByTime(3000);
      expect(modal.isFlipped()).toBe(true);
      expect(onAutoFlipComplete).not.toHaveBeenCalled();

      // After another 4s -> flips back to front photo
      vi.advanceTimersByTime(4000);
      expect(modal.isFlipped()).toBe(false);
      expect(onAutoFlipComplete).not.toHaveBeenCalled();

      // After another 2.2s -> signals completion
      vi.advanceTimersByTime(2200);
      expect(onAutoFlipComplete).toHaveBeenCalledTimes(1);

      modal.dispose();
    });

    it('cancels auto-flip timers when user manually flips or hides the modal', () => {
      const container = document.createElement('div');
      const onAutoFlipComplete = vi.fn();
      const onUserInteract = vi.fn();
      const modal = new MemoryCardModal(container, {
        onPrev: vi.fn(),
        onNext: vi.fn(),
        onClose: vi.fn(),
        onSaveNote: vi.fn(),
        onDelete: vi.fn(),
        onUserInteract,
        onAutoFlipComplete,
      });

      modal.show(sampleItem, { autoFlip: true, reducedMotion: true });
      vi.advanceTimersByTime(1500);
      const flipBtn = modal.backdrop.querySelectorAll('button')[1];
      flipBtn.click();

      expect(onUserInteract).toHaveBeenCalledTimes(1);
      expect(modal.isFlipped()).toBe(true);

      vi.advanceTimersByTime(10000);
      expect(onAutoFlipComplete).not.toHaveBeenCalled();

      modal.hide(true);
      expect(modal.isOpen()).toBe(false);
      modal.dispose();
    });
  });

  it('syncs wishes, constellations, and audio metadata with ServerPhotoStore', async () => {
    const origFetch = globalThis.fetch;
    const calls: Array<{ url: string; method: string }> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method || 'GET';
      calls.push({ url, method });
      if (url === '/api/wishes' && method === 'GET') {
        return new Response(
          JSON.stringify([{ id: 'w1', text: 'Snow', createdAt: 10 }]),
          { status: 200 }
        );
      }
      if (url === '/api/constellations' && method === 'GET') {
        return new Response(
          JSON.stringify([{ id: 'c1', points: [[0, 0, 0]], color: '#fff', createdAt: 20 }]),
          { status: 200 }
        );
      }
      if (url === '/api/audio/meta') {
        return new Response(
          JSON.stringify({ exists: true, url: '/api/audio', updatedAt: 123 }),
          { status: 200 }
        );
      }
      if (url === '/api/audio' && method === 'PUT') {
        return new Response(
          JSON.stringify({ exists: true, originalName: 'carol.mp3', url: '/api/audio' }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    try {
      const store = new ServerPhotoStore();
      const wishes = await store.listWishes();
      expect(wishes).toHaveLength(1);
      await store.saveWishes(wishes);

      const constellations = await store.listConstellations();
      expect(constellations).toHaveLength(1);
      await store.saveConstellations(constellations);

      const meta = await store.getAudioMeta();
      expect(meta.exists).toBe(true);

      const audioFile = new File([new Uint8Array([1, 2, 3])], 'carol.mp3', {
        type: 'audio/mpeg',
      });
      const progressEvents: number[] = [];
      const origXhr = globalThis.XMLHttpRequest;
      // Force fetch branch in happy-dom to verify progress completion callback cleanly
      (globalThis as unknown as { XMLHttpRequest?: unknown }).XMLHttpRequest = undefined;
      try {
        const uploaded = await store.uploadAudio(audioFile, (r) =>
          progressEvents.push(r)
        );
        expect(uploaded.exists).toBe(true);
        expect(progressEvents).toContain(1);
      } finally {
        globalThis.XMLHttpRequest = origXhr;
      }
      await store.deleteAudio();

      expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
        'GET /api/wishes',
        'PUT /api/wishes',
        'GET /api/constellations',
        'PUT /api/constellations',
        'GET /api/audio/meta',
        'PUT /api/audio',
        'DELETE /api/audio',
      ]);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('fetches thumbUrl first in listMemories and upgrades via fetchFullImage', async () => {
    const origFetch = globalThis.fetch;
    const requested: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requested.push(url);
      if (url === '/api/memories') {
        return new Response(
          JSON.stringify([
            {
              id: 'm1',
              title: 'Snow',
              note: '',
              createdAt: 1,
              updatedAt: 1,
              mimeType: 'image/jpeg',
              imageUrl: '/api/memories/m1/image',
              thumbUrl: '/api/memories/m1/thumb',
            },
          ]),
          { status: 200 }
        );
      }
      if (url === '/api/memories/m1/thumb') {
        return new Response(new Blob(['thumb'], { type: 'image/jpeg' }), { status: 200 });
      }
      return new Response(new Blob(['full-res-img'], { type: 'image/jpeg' }), { status: 200 });
    }) as typeof fetch;

    try {
      const store = new ServerPhotoStore();
      const items = await store.listMemories();
      expect(items).toHaveLength(1);
      expect(items[0].fullImageUrl).toBe('/api/memories/m1/image');
      expect(items[0].fullLoaded).toBe(false);
      expect(requested).toEqual(['/api/memories', '/api/memories/m1/thumb']);

      const fullBlob = await store.fetchFullImage(items[0].fullImageUrl!);
      expect(fullBlob.size).toBeGreaterThan(5);
      expect(requested).toContain('/api/memories/m1/image');
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
