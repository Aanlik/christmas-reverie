import { describe, it, expect } from 'vitest';
import type { NormalizedLandmark } from '../app/types.ts';
import { StateMachine } from '../app/StateMachine.ts';
import {
  mapHandBrushToCenter,
  pickRandomFireworksMode,
} from '../app/AppController.ts';
import { shouldSuggestNewYear } from '../app/HolidayHelper.ts';
import { classifyLandmarks, classifyTwoHands } from '../interactions/GestureClassifier.ts';
import { GestureArbitrator } from '../interactions/GestureArbitrator.ts';
import { MemoryDB } from '../storage/MemoryDB.ts';
import { ServerPhotoStore } from '../storage/ServerPhotoStore.ts';
import { validateAndParseBackup } from '../storage/BackupService.ts';

function makeHand(
  cx: number,
  cy: number,
  opts?: { indexOnly?: boolean; allExt?: boolean }
): NormalizedLandmark[] {
  const lm: NormalizedLandmark[] = Array.from({ length: 21 }, () => ({
    x: cx,
    y: cy,
    z: 0,
  }));
  lm[0] = { x: cx, y: cy + 0.1, z: 0 };
  lm[9] = { x: cx, y: cy - 0.1, z: 0 };
  lm[5] = { x: cx - 0.04, y: cy - 0.08, z: 0 };
  lm[6] = { x: cx - 0.04, y: cy - 0.14, z: 0 };
  lm[8] = { x: cx - 0.04, y: cy - 0.25, z: 0 };
  lm[4] = { x: cx - 0.08, y: cy - 0.05, z: 0 };

  if (opts?.indexOnly) {
    lm[10] = { x: cx, y: cy - 0.14, z: 0 };
    lm[12] = { x: cx, y: cy - 0.08, z: 0 };
    lm[14] = { x: cx + 0.04, y: cy - 0.14, z: 0 };
    lm[16] = { x: cx + 0.04, y: cy - 0.08, z: 0 };
    lm[18] = { x: cx + 0.08, y: cy - 0.14, z: 0 };
    lm[20] = { x: cx + 0.08, y: cy - 0.08, z: 0 };
  } else if (opts?.allExt) {
    lm[10] = { x: cx, y: cy - 0.14, z: 0 };
    lm[12] = { x: cx, y: cy - 0.26, z: 0 };
    lm[14] = { x: cx + 0.04, y: cy - 0.14, z: 0 };
    lm[16] = { x: cx + 0.04, y: cy - 0.25, z: 0 };
    lm[18] = { x: cx + 0.08, y: cy - 0.14, z: 0 };
    lm[20] = { x: cx + 0.08, y: cy - 0.24, z: 0 };
  }
  return lm;
}

describe('P1 & P2 Features', () => {
  it('handles GLOBE and SCATTER state transitions and restores priorScene (A21)', () => {
    const sm = new StateMachine();
    sm.dispatch({ type: 'INIT_COMPLETE', skipIntro: true });
    sm.dispatch({ type: 'SET_NEBULA' });
    expect(sm.dispatch({ type: 'ENTER_GLOBE' })).toBe(true);
    expect(sm.getSnapshot().scene).toBe('GLOBE');
    expect(sm.dispatch({ type: 'EXIT_GLOBE' })).toBe(true);
    expect(sm.getSnapshot().scene).toBe('NEBULA');

    // SCATTER transition and restoration of lastBaseScene (NEBULA -> SCATTER -> NEBULA)
    sm.dispatch({ type: 'SET_NEBULA' });
    expect(sm.dispatch({ type: 'SET_SCATTER' })).toBe(true);
    expect(sm.getSnapshot().scene).toBe('SCATTER');
    expect(sm.dispatch({ type: 'START_FIREWORKS', mode: 'photo' })).toBe(true);
    expect(sm.dispatch({ type: 'FIREWORKS_FINISHED' })).toBe(true);
    expect(sm.getSnapshot().scene).toBe('SCATTER');
    expect(sm.dispatch({ type: 'RESTORE_BASE_SCENE' })).toBe(true);
    expect(sm.getSnapshot().scene).toBe('NEBULA');

    // TREE -> SCATTER -> RESTORE_BASE_SCENE -> TREE
    sm.dispatch({ type: 'SET_TREE' });
    sm.dispatch({ type: 'SET_SCATTER' });
    sm.dispatch({ type: 'RESTORE_BASE_SCENE' });
    expect(sm.getSnapshot().scene).toBe('TREE');
  });

  it('switches themes on fast palm left/right swipe and picks random fireworks', () => {
    const arb = new GestureArbitrator();
    const ctx = {
      scene: 'TREE' as const,
      suppressed: false,
      brushMode: false,
      twoHandZoomEnabled: true,
      twoHandGlobeEnabled: true,
      twoHandHeartEnabled: true,
      swipeMeteorEnabled: true,
      swipeThemeEnabled: true,
    };

    // Fast right swipe (mirrored palmX: 0.25 -> 0.45 -> 0.65)
    const rightCmds = [0.75, 0.55, 0.35].flatMap((rawX, idx) => {
      const palm = classifyLandmarks(makeHand(rawX, 0.55, { allExt: true }), false);
      return arb.process(palm, ctx, 500 + idx * 80).map((c) => c.type);
    });
    expect(rightCmds).toContain('THEME_NEXT');

    // Fast left swipe after cooldown
    const leftCmds = [0.35, 0.55, 0.75].flatMap((rawX, idx) => {
      const palm = classifyLandmarks(makeHand(rawX, 0.55, { allExt: true }), false);
      return arb.process(palm, ctx, 2000 + idx * 80).map((c) => c.type);
    });
    expect(leftCmds).toContain('THEME_PREV');

    // Random fireworks selector covers all 3 modes
    expect(pickRandomFireworksMode(() => 0.1)).toBe('classic');
    expect(pickRandomFireworksMode(() => 0.5)).toBe('text');
    expect(pickRandomFireworksMode(() => 0.9)).toBe('photo');

    // Hand brush coordinates anchor starting point at exact screen center (0.5, 0.5)
    expect(mapHandBrushToCenter(0.32, 0.68, 0.32, 0.68)).toEqual({
      x: 0.5,
      y: 0.5,
    });
    const moved = mapHandBrushToCenter(0.42, 0.58, 0.32, 0.68);
    expect(moved.x).toBeGreaterThan(0.5);
    expect(moved.y).toBeLessThan(0.5);

    // Brush mode locks all other arbitrator gestures (OPEN_PALM / FIST / VICTORY)
    const palm = classifyLandmarks(makeHand(0.5, 0.55, { allExt: true }), false);
    const lockedCmds = arb.process(
      palm,
      {
        scene: 'TREE',
        suppressed: false,
        brushMode: true,
        twoHandZoomEnabled: true,
        twoHandGlobeEnabled: true,
        twoHandHeartEnabled: true,
        swipeMeteorEnabled: true,
        swipeThemeEnabled: true,
      },
      5000
    );
    expect(lockedCmds).toEqual([]);
  });

  it('gracefully reports ServerPhotoStore unavailable when no API is running', async () => {
    const store = new ServerPhotoStore();
    expect(await store.checkAvailability()).toBe(false);
    expect(store.isAvailable()).toBe(false);
  });

  it('classifies two-hand zoom, globe, and heart with mutual exclusion (A20)', () => {
    const left = makeHand(0.25, 0.55);
    const right = makeHand(0.75, 0.55);
    const zoom = classifyTwoHands(left, right);
    expect(zoom?.kind).toBe('TWO_HAND_ZOOM');

    // Close palms together -> TWO_HAND_GLOBE
    const closeA = makeHand(0.49, 0.55);
    const closeB = makeHand(0.52, 0.55);
    const globe = classifyTwoHands(closeA, closeB);
    expect(globe?.kind).toBe('TWO_HAND_GLOBE');

    // Wrists apart, thumb & index tips touching -> TWO_HAND_HEART
    const heartA = makeHand(0.32, 0.55);
    const heartB = makeHand(0.68, 0.55);
    heartA[8] = { x: 0.5, y: 0.45, z: 0 };
    heartB[8] = { x: 0.51, y: 0.45, z: 0 };
    heartA[4] = { x: 0.5, y: 0.58, z: 0 };
    heartB[4] = { x: 0.51, y: 0.58, z: 0 };
    const heart = classifyTwoHands(heartA, heartB);
    expect(heart?.kind).toBe('TWO_HAND_HEART');
  });

  it('suppresses single-finger meteor swipe when brushMode is active (A20)', () => {
    const arb = new GestureArbitrator();
    const frames = [0.25, 0.4, 0.6].map((rawX) =>
      classifyLandmarks(makeHand(rawX, 0.55, { indexOnly: true }), false)
    );

    const brushCmds: string[] = [];
    frames.forEach((f, idx) => {
      const out = arb.process(
        f,
        {
          scene: 'TREE',
          suppressed: false,
          brushMode: true,
          twoHandZoomEnabled: true,
          twoHandGlobeEnabled: true,
          twoHandHeartEnabled: true,
          swipeMeteorEnabled: true,
          swipeThemeEnabled: true,
        },
        idx * 100
      );
      brushCmds.push(...out.map((c) => c.type));
    });
    expect(brushCmds).not.toContain('TRIGGER_METEOR_SHOWER');

    arb.reset();
    const normalCmds: string[] = [];
    frames.forEach((f, idx) => {
      const out = arb.process(
        f,
        {
          scene: 'TREE',
          suppressed: false,
          brushMode: false,
          twoHandZoomEnabled: true,
          twoHandGlobeEnabled: true,
          twoHandHeartEnabled: true,
          swipeMeteorEnabled: true,
          swipeThemeEnabled: true,
        },
        1000 + idx * 100
      );
      normalCmds.push(...out.map((c) => c.type));
    });
    expect(normalCmds).toContain('TRIGGER_METEOR_SHOWER');
  });

  it('persists constellations and wishes in MemoryDB fallback and validates backups (A22)', async () => {
    const db = new MemoryDB();
    await db.init();
    await db.putConstellation({
      id: 'c1',
      points: [
        [0, 0, 0],
        [1, 1, 0],
        [2, 0, 0],
      ],
      color: '#00CFFF',
      createdAt: 100,
    });
    await db.putWish({ id: 'w1', text: 'Peace & Joy', createdAt: 200 });
    expect(await db.listConstellations()).toHaveLength(1);
    expect(await db.listWishes()).toHaveLength(1);

    // Reject malformed/corrupt backup JSON cleanly
    expect(() => validateAndParseBackup('{not valid json')).toThrow();
    expect(() =>
      validateAndParseBackup(JSON.stringify({ format: 'wrong', version: 99 }))
    ).toThrow();

    const valid = validateAndParseBackup(
      JSON.stringify({
        format: 'christmas-reverie-backup',
        version: 1,
        exportedAt: Date.now(),
        settings: { theme: 'cyber-era', holidayMode: 'newyear' },
        memories: [],
        constellations: [
          {
            id: 'c2',
            points: [
              [0, 0, 0],
              [1, 2, 0],
              [2, 1, 0],
            ],
            color: '#F54BDE',
            createdAt: 10,
          },
        ],
        wishes: [{ id: 'w2', text: 'Happy New Year', createdAt: 20 }],
      })
    );
    expect(valid.settings.theme).toBe('cyber-era');
    expect(valid.constellations).toHaveLength(1);
    expect(valid.wishes).toHaveLength(1);
  });

  it('suggests New Year mode only from Dec 29 to Jan 5', () => {
    expect(shouldSuggestNewYear(new Date('2026-12-25T12:00:00'))).toBe(false);
    expect(shouldSuggestNewYear(new Date('2026-12-31T20:00:00'))).toBe(true);
    expect(shouldSuggestNewYear(new Date('2027-01-03T10:00:00'))).toBe(true);
    expect(shouldSuggestNewYear(new Date('2027-01-06T10:00:00'))).toBe(false);
  });
});
